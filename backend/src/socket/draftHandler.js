const db = require('../db');
const { getFullDraftState } = require('../routes/drafts');

// Compute which pick_order player picks at a given overall pick number (snake draft)
function computePickerForOverall(overallPick, numPlayers) {
  const round = Math.ceil(overallPick / numPlayers);
  const positionInRound = (overallPick - 1) % numPlayers; // 0-based
  const pickerIndex = round % 2 === 1
    ? positionInRound               // odd round: left to right
    : numPlayers - 1 - positionInRound; // even round: right to left
  return { pickOrder: pickerIndex + 1, round };
}

module.exports = function registerDraftHandlers(io, socket, activeTimers) {

  // ─── Timer helpers ────────────────────────────────────────────────────────

  function clearTimer(roomCode) {
    const handles = activeTimers.get(roomCode);
    if (handles) {
      clearTimeout(handles.timeout);
      clearInterval(handles.interval);
      activeTimers.delete(roomCode);
    }
  }

  function startTimer(roomCode, seconds, onExpire) {
    clearTimer(roomCode);

    let remaining = seconds;

    const interval = setInterval(() => {
      remaining--;
      io.to(roomCode).emit('timer_tick', { secondsRemaining: remaining });
    }, 1000);

    const timeout = setTimeout(() => {
      clearInterval(interval);
      activeTimers.delete(roomCode);
      onExpire();
    }, seconds * 1000);

    activeTimers.set(roomCode, { timeout, interval });
  }

  // ─── Pick execution (used by both make_pick and auto-pick) ───────────────

  async function executePick(draft, participant, item) {
    const overallPick = draft.current_pick_number;
    const numPlayers = draft.num_players;
    const { round } = computePickerForOverall(overallPick, numPlayers);
    const pickInRound = ((overallPick - 1) % numPlayers) + 1;
    const roomCode = draft.room_code;

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Insert the pick
      const pickResult = await client.query(
        `INSERT INTO draft_picks
           (draft_id, participant_id, item_id, round, pick_in_round, overall_pick)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [draft.id, participant.id, item.id, round, pickInRound, overallPick]
      );

      // Mark item as drafted
      await client.query(
        'UPDATE draft_items SET is_drafted = true WHERE id = $1',
        [item.id]
      );

      const nextPickNumber = overallPick + 1;
      const totalPicks = draft.num_rounds * numPlayers;
      const isComplete = nextPickNumber > totalPicks;

      if (isComplete) {
        await client.query(
          'UPDATE drafts SET status = $1, current_pick_number = $2 WHERE id = $3',
          ['complete', nextPickNumber, draft.id]
        );
        await client.query('COMMIT');

        clearTimer(roomCode);

        // Fetch all picks for the final results
        const allPicksResult = await db.query(
          `SELECT dp.*, di.name AS item_name, dpart.display_name
           FROM draft_picks dp
           JOIN draft_items di ON dp.item_id = di.id
           JOIN draft_participants dpart ON dp.participant_id = dpart.id
           WHERE dp.draft_id = $1
           ORDER BY dp.overall_pick`,
          [draft.id]
        );

        io.to(roomCode).emit('draft_complete', { picks: allPicksResult.rows });
      } else {
        await client.query(
          'UPDATE drafts SET current_pick_number = $1 WHERE id = $2',
          [nextPickNumber, draft.id]
        );
        await client.query('COMMIT');

        const nextPicker = computePickerForOverall(nextPickNumber, numPlayers);

        const nextParticipantResult = await db.query(
          'SELECT * FROM draft_participants WHERE draft_id = $1 AND pick_order = $2',
          [draft.id, nextPicker.pickOrder]
        );
        const nextParticipant = nextParticipantResult.rows[0];

        io.to(roomCode).emit('pick_made', {
          pick: {
            ...pickResult.rows[0],
            item_name: item.name,
            display_name: participant.display_name,
          },
          nextPickerId: nextParticipant?.id,
          timerSeconds: draft.seconds_per_pick,
        });

        // Start timer for next pick
        startTimer(roomCode, draft.seconds_per_pick, () => {
          autoPickForDraft(roomCode, draft.id, nextPickNumber, draft.seconds_per_pick, numPlayers, draft.num_rounds);
        });
      }
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Pick transaction failed:', err);
    } finally {
      client.release();
    }
  }

  // ─── Auto-pick when timer expires ────────────────────────────────────────

  async function autoPickForDraft(roomCode, draftId, currentPickNumber, secondsPerPick, numPlayers, numRounds) {
    try {
      // Refetch draft to ensure we have current state
      const draftResult = await db.query('SELECT * FROM drafts WHERE id = $1', [draftId]);
      const draft = draftResult.rows[0];

      if (!draft || draft.status !== 'active') return;
      if (draft.current_pick_number !== currentPickNumber) return; // stale timer

      // Find first available item
      const itemResult = await db.query(
        'SELECT * FROM draft_items WHERE draft_id = $1 AND is_drafted = false ORDER BY name ASC LIMIT 1',
        [draftId]
      );

      if (!itemResult.rows[0]) {
        // No items left — mark complete
        await db.query('UPDATE drafts SET status = $1 WHERE id = $2', ['complete', draftId]);
        io.to(roomCode).emit('draft_complete', { picks: [] });
        return;
      }

      const picker = computePickerForOverall(currentPickNumber, numPlayers);
      const participantResult = await db.query(
        'SELECT * FROM draft_participants WHERE draft_id = $1 AND pick_order = $2',
        [draftId, picker.pickOrder]
      );

      if (!participantResult.rows[0]) return;

      io.to(roomCode).emit('auto_picked', {
        participantName: participantResult.rows[0].display_name,
        itemName: itemResult.rows[0].name,
      });

      await executePick(draft, participantResult.rows[0], itemResult.rows[0]);
    } catch (err) {
      console.error('Auto-pick failed:', err);
    }
  }

  // ─── join_room ────────────────────────────────────────────────────────────

  socket.on('join_room', async ({ roomCode, participantId }) => {
    if (!roomCode) return;
    socket.join(roomCode);

    try {
      const state = await getFullDraftState(roomCode.toUpperCase());
      if (!state) return;

      socket.emit('room_state', { ...state, myParticipantId: participantId });
    } catch (err) {
      console.error('Error sending room state:', err);
    }
  });

  // ─── start_draft ──────────────────────────────────────────────────────────

  socket.on('start_draft', async ({ roomCode, participantId }) => {
    try {
      // Verify requester is the host
      const hostCheck = await db.query(
        'SELECT is_host FROM draft_participants WHERE id = $1',
        [participantId]
      );
      if (!hostCheck.rows[0]?.is_host) return;

      // Verify draft is in lobby status
      const draftResult = await db.query(
        'SELECT * FROM drafts WHERE room_code = $1',
        [roomCode.toUpperCase()]
      );
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'lobby') return;

      // Verify all player slots are filled
      const countResult = await db.query(
        'SELECT COUNT(*) FROM draft_participants WHERE draft_id = $1',
        [draft.id]
      );
      if (parseInt(countResult.rows[0].count) < draft.num_players) return;

      // Update status to active, set pick 1
      await db.query(
        'UPDATE drafts SET status = $1, current_pick_number = 1 WHERE id = $2',
        ['active', draft.id]
      );

      // First picker is always pick_order = 1
      const firstPickerResult = await db.query(
        'SELECT * FROM draft_participants WHERE draft_id = $1 AND pick_order = 1',
        [draft.id]
      );
      const firstPicker = firstPickerResult.rows[0];

      io.to(roomCode).emit('draft_started', {
        firstPickerId: firstPicker.id,
        timerSeconds: draft.seconds_per_pick,
      });

      // Start timer for first pick
      startTimer(roomCode, draft.seconds_per_pick, () => {
        autoPickForDraft(
          roomCode, draft.id, 1,
          draft.seconds_per_pick, draft.num_players, draft.num_rounds
        );
      });
    } catch (err) {
      console.error('Error starting draft:', err);
    }
  });

  // ─── make_pick ────────────────────────────────────────────────────────────

  socket.on('make_pick', async ({ roomCode, participantId, itemId }) => {
    try {
      const draftResult = await db.query(
        'SELECT * FROM drafts WHERE room_code = $1',
        [roomCode.toUpperCase()]
      );
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'active') return;

      // Verify it's this player's turn
      const expectedPicker = computePickerForOverall(draft.current_pick_number, draft.num_players);
      const pickerResult = await db.query(
        'SELECT * FROM draft_participants WHERE draft_id = $1 AND pick_order = $2',
        [draft.id, expectedPicker.pickOrder]
      );
      const picker = pickerResult.rows[0];
      if (!picker || picker.id !== participantId) return;

      // Verify item is available
      const itemResult = await db.query(
        'SELECT * FROM draft_items WHERE id = $1 AND draft_id = $2 AND is_drafted = false',
        [itemId, draft.id]
      );
      if (!itemResult.rows[0]) return;

      await executePick(draft, picker, itemResult.rows[0]);
    } catch (err) {
      console.error('Error processing pick:', err);
    }
  });

  // ─── disconnect ───────────────────────────────────────────────────────────

  socket.on('disconnect', () => {
    // Socket.io automatically removes the socket from all rooms on disconnect.
    // No cleanup needed — timer continues server-side, reconnect via join_room.
  });
};
