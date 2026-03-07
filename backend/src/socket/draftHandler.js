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

module.exports = function registerDraftHandlers(io, socket, activeTimers, activeAuctions) {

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

  // ─── SNAKE DRAFT: Pick execution ──────────────────────────────────────────

  async function executePick(draft, participant, item) {
    const overallPick = draft.current_pick_number;
    const numPlayers = draft.num_players;
    const { round } = computePickerForOverall(overallPick, numPlayers);
    const pickInRound = ((overallPick - 1) % numPlayers) + 1;
    const roomCode = draft.room_code;

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const pickResult = await client.query(
        `INSERT INTO draft_picks
           (draft_id, participant_id, item_id, round, pick_in_round, overall_pick)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [draft.id, participant.id, item.id, round, pickInRound, overallPick]
      );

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

  async function autoPickForDraft(roomCode, draftId, currentPickNumber, secondsPerPick, numPlayers, numRounds) {
    try {
      const draftResult = await db.query('SELECT * FROM drafts WHERE id = $1', [draftId]);
      const draft = draftResult.rows[0];

      if (!draft || draft.status !== 'active') return;
      if (draft.current_pick_number !== currentPickNumber) return; // stale timer

      const itemResult = await db.query(
        'SELECT * FROM draft_items WHERE draft_id = $1 AND is_drafted = false ORDER BY name ASC LIMIT 1',
        [draftId]
      );

      if (!itemResult.rows[0]) {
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

  // ─── AUCTION DRAFT: Nomination and bidding ────────────────────────────────

  // Get all participants with their pick counts for a draft
  async function getParticipantsWithStats(draftId) {
    const result = await db.query(
      `SELECT dp.id, dp.display_name, dp.pick_order, dp.is_host, dp.budget_remaining,
              COUNT(pick.id)::int AS picks_count
       FROM draft_participants dp
       LEFT JOIN draft_picks pick ON pick.participant_id = dp.id
       WHERE dp.draft_id = $1
       GROUP BY dp.id
       ORDER BY dp.pick_order`,
      [draftId]
    );
    return result.rows;
  }

  // Determine which participant should nominate for a given nomination number,
  // skipping players whose rosters are already full.
  async function getNominator(draftId, nominationNumber, numPlayers, numRounds) {
    const participants = await getParticipantsWithStats(draftId);
    const startIndex = (nominationNumber - 1) % numPlayers;

    for (let offset = 0; offset < numPlayers; offset++) {
      const idx = (startIndex + offset) % numPlayers;
      const p = participants[idx];
      if (p && p.picks_count < numRounds) return p;
    }
    return null; // All rosters full
  }

  // Start the nomination phase for a given nomination number
  async function startNominationPhase(roomCode, draft) {
    const nominationNumber = draft.current_pick_number;
    const nominator = await getNominator(draft.id, nominationNumber, draft.num_players, draft.num_rounds);

    if (!nominator) return; // Draft should be complete

    activeAuctions.set(roomCode, {
      phase: 'nominating',
      nominatorId: nominator.id,
      nominationNumber,
      timerStartedAt: Date.now(),
      timerDuration: draft.seconds_per_nomination * 1000,
    });

    io.to(roomCode).emit('nomination_phase', {
      nominatorId: nominator.id,
      timerSeconds: draft.seconds_per_nomination,
    });

    startTimer(roomCode, draft.seconds_per_nomination, () => {
      autoNominate(roomCode, draft.id, nominationNumber);
    });
  }

  // Auto-nominate the first available item when nomination timer expires
  async function autoNominate(roomCode, draftId, nominationNumber) {
    try {
      const draftResult = await db.query('SELECT * FROM drafts WHERE id = $1', [draftId]);
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'active' || draft.current_pick_number !== nominationNumber) return;

      const currentAuction = activeAuctions.get(roomCode);
      if (!currentAuction || currentAuction.phase !== 'nominating') return;

      const itemResult = await db.query(
        'SELECT * FROM draft_items WHERE draft_id = $1 AND is_drafted = false ORDER BY name ASC LIMIT 1',
        [draftId]
      );

      if (!itemResult.rows[0]) return;
      const item = itemResult.rows[0];

      io.to(roomCode).emit('auto_nominated', {
        itemName: item.name,
        nominatorId: currentAuction.nominatorId,
      });

      await startBiddingPhase(roomCode, draft, item, currentAuction.nominatorId);
    } catch (err) {
      console.error('Auto-nominate failed:', err);
    }
  }

  // Transition to bidding phase for a nominated item
  async function startBiddingPhase(roomCode, draft, item, nominatorId) {
    activeAuctions.set(roomCode, {
      phase: 'bidding',
      itemId: item.id,
      itemName: item.name,
      nominatorId,
      highBid: 0,
      highBidderId: null,
      nominationNumber: draft.current_pick_number,
      timerStartedAt: Date.now(),
      timerDuration: draft.seconds_per_bid * 1000,
    });

    io.to(roomCode).emit('item_nominated', {
      item: { id: item.id, name: item.name },
      nominatorId,
      timerSeconds: draft.seconds_per_bid,
    });

    startTimer(roomCode, draft.seconds_per_bid, () => {
      resolveAuction(roomCode, draft.id, draft.current_pick_number);
    });
  }

  // Resolve the auction: award item to highest bidder (or nominator at $1 if no bids)
  async function resolveAuction(roomCode, draftId, nominationNumber) {
    try {
      const auction = activeAuctions.get(roomCode);
      if (!auction || auction.phase !== 'bidding' || auction.nominationNumber !== nominationNumber) return;

      const draftResult = await db.query('SELECT * FROM drafts WHERE id = $1', [draftId]);
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'active' || draft.current_pick_number !== nominationNumber) return;

      // Determine winner: highest bidder, or nominator for $1 if no bids
      let winnerId = auction.highBidderId || auction.nominatorId;
      let winAmount = auction.highBid > 0 ? auction.highBid : 1;

      const [winnerResult, itemResult] = await Promise.all([
        db.query('SELECT * FROM draft_participants WHERE id = $1', [winnerId]),
        db.query('SELECT * FROM draft_items WHERE id = $1', [auction.itemId]),
      ]);

      const winner = winnerResult.rows[0];
      const item = itemResult.rows[0];
      if (!winner || !item) return;

      const client = await db.connect();
      try {
        await client.query('BEGIN');

        const overallPick = nominationNumber;
        const round = Math.ceil(overallPick / draft.num_players);
        const pickInRound = ((overallPick - 1) % draft.num_players) + 1;

        const pickResult = await client.query(
          `INSERT INTO draft_picks
             (draft_id, participant_id, item_id, round, pick_in_round, overall_pick, bid_amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [draftId, winnerId, auction.itemId, round, pickInRound, overallPick, winAmount]
        );

        await client.query('UPDATE draft_items SET is_drafted = true WHERE id = $1', [auction.itemId]);

        await client.query(
          'UPDATE draft_participants SET budget_remaining = budget_remaining - $1 WHERE id = $2',
          [winAmount, winnerId]
        );

        const nextPickNumber = nominationNumber + 1;
        const totalPicks = draft.num_rounds * draft.num_players;
        const isComplete = nextPickNumber > totalPicks;

        if (isComplete) {
          await client.query(
            'UPDATE drafts SET status = $1, current_pick_number = $2 WHERE id = $3',
            ['complete', nextPickNumber, draftId]
          );
          await client.query('COMMIT');

          activeAuctions.delete(roomCode);
          clearTimer(roomCode);

          const allPicksResult = await db.query(
            `SELECT dp.*, di.name AS item_name, dpart.display_name
             FROM draft_picks dp
             JOIN draft_items di ON dp.item_id = di.id
             JOIN draft_participants dpart ON dp.participant_id = dpart.id
             WHERE dp.draft_id = $1
             ORDER BY dp.overall_pick`,
            [draftId]
          );

          io.to(roomCode).emit('draft_complete', { picks: allPicksResult.rows });
        } else {
          await client.query(
            'UPDATE drafts SET current_pick_number = $1 WHERE id = $2',
            [nextPickNumber, draftId]
          );
          await client.query('COMMIT');

          const updatedWinnerResult = await db.query(
            'SELECT budget_remaining FROM draft_participants WHERE id = $1',
            [winnerId]
          );
          const winnerBudgetRemaining = updatedWinnerResult.rows[0]?.budget_remaining ?? 0;

          io.to(roomCode).emit('auction_won', {
            pick: {
              ...pickResult.rows[0],
              item_name: item.name,
              display_name: winner.display_name,
            },
            winnerId,
            winAmount,
            winnerBudgetRemaining,
          });

          activeAuctions.delete(roomCode);

          // Start next nomination phase
          await startNominationPhase(roomCode, { ...draft, current_pick_number: nextPickNumber });
        }
      } catch (err) {
        await client.query('ROLLBACK');
        console.error('Resolve auction transaction failed:', err);
      } finally {
        client.release();
      }
    } catch (err) {
      console.error('Resolve auction failed:', err);
    }
  }

  // ─── join_room ────────────────────────────────────────────────────────────

  socket.on('join_room', async ({ roomCode, participantId }) => {
    if (!roomCode) return;
    const code = roomCode.toUpperCase();
    socket.join(code);

    try {
      const state = await getFullDraftState(code);
      if (!state) return;

      // Include current auction state so reconnecting players can restore UI
      const currentAuction = activeAuctions.get(code);
      let auctionState = null;
      if (currentAuction) {
        const elapsed = Date.now() - (currentAuction.timerStartedAt || Date.now());
        const timerRemaining = Math.max(0, Math.ceil((currentAuction.timerDuration - elapsed) / 1000));
        auctionState = {
          phase: currentAuction.phase,
          nominatorId: currentAuction.nominatorId,
          itemId: currentAuction.itemId,
          itemName: currentAuction.itemName,
          highBid: currentAuction.highBid || 0,
          highBidderId: currentAuction.highBidderId,
          timerRemaining,
        };
      }

      socket.emit('room_state', { ...state, myParticipantId: participantId, currentAuction: auctionState });
    } catch (err) {
      console.error('Error sending room state:', err);
    }
  });

  // ─── start_draft ──────────────────────────────────────────────────────────

  socket.on('start_draft', async ({ roomCode, participantId }) => {
    try {
      const code = roomCode.toUpperCase();

      const hostCheck = await db.query(
        'SELECT is_host FROM draft_participants WHERE id = $1',
        [participantId]
      );
      if (!hostCheck.rows[0]?.is_host) return;

      const draftResult = await db.query(
        'SELECT * FROM drafts WHERE room_code = $1',
        [code]
      );
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'lobby') return;

      const countResult = await db.query(
        'SELECT COUNT(*) FROM draft_participants WHERE draft_id = $1',
        [draft.id]
      );
      if (parseInt(countResult.rows[0].count) < draft.num_players) return;

      if (draft.draft_type === 'auction') {
        // Initialize each participant's budget
        await db.query(
          'UPDATE draft_participants SET budget_remaining = $1 WHERE draft_id = $2',
          [draft.budget_per_player, draft.id]
        );

        await db.query(
          'UPDATE drafts SET status = $1, current_pick_number = 1 WHERE id = $2',
          ['active', draft.id]
        );

        io.to(code).emit('draft_started', { draftType: 'auction' });

        await startNominationPhase(code, { ...draft, status: 'active', current_pick_number: 1 });

      } else {
        // Snake draft
        await db.query(
          'UPDATE drafts SET status = $1, current_pick_number = 1 WHERE id = $2',
          ['active', draft.id]
        );

        const firstPickerResult = await db.query(
          'SELECT * FROM draft_participants WHERE draft_id = $1 AND pick_order = 1',
          [draft.id]
        );
        const firstPicker = firstPickerResult.rows[0];

        io.to(code).emit('draft_started', {
          draftType: 'snake',
          firstPickerId: firstPicker.id,
          timerSeconds: draft.seconds_per_pick,
        });

        startTimer(code, draft.seconds_per_pick, () => {
          autoPickForDraft(code, draft.id, 1, draft.seconds_per_pick, draft.num_players, draft.num_rounds);
        });
      }
    } catch (err) {
      console.error('Error starting draft:', err);
    }
  });

  // ─── make_pick (snake only) ───────────────────────────────────────────────

  socket.on('make_pick', async ({ roomCode, participantId, itemId }) => {
    try {
      const draftResult = await db.query(
        'SELECT * FROM drafts WHERE room_code = $1',
        [roomCode.toUpperCase()]
      );
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'active' || draft.draft_type === 'auction') return;

      const expectedPicker = computePickerForOverall(draft.current_pick_number, draft.num_players);
      const pickerResult = await db.query(
        'SELECT * FROM draft_participants WHERE draft_id = $1 AND pick_order = $2',
        [draft.id, expectedPicker.pickOrder]
      );
      const picker = pickerResult.rows[0];
      if (!picker || picker.id !== participantId) return;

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

  // ─── nominate_item (auction only) ────────────────────────────────────────

  socket.on('nominate_item', async ({ roomCode, participantId, itemId }) => {
    try {
      const code = roomCode.toUpperCase();
      const auction = activeAuctions.get(code);
      if (!auction || auction.phase !== 'nominating') return;
      if (auction.nominatorId !== participantId) return;

      const draftResult = await db.query('SELECT * FROM drafts WHERE room_code = $1', [code]);
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'active') return;

      const itemResult = await db.query(
        'SELECT * FROM draft_items WHERE id = $1 AND draft_id = $2 AND is_drafted = false',
        [itemId, draft.id]
      );
      if (!itemResult.rows[0]) return;

      clearTimer(code);
      await startBiddingPhase(code, draft, itemResult.rows[0], participantId);
    } catch (err) {
      console.error('Error nominating item:', err);
    }
  });

  // ─── place_bid (auction only) ─────────────────────────────────────────────

  socket.on('place_bid', async ({ roomCode, participantId, amount }) => {
    try {
      const code = roomCode.toUpperCase();
      const auction = activeAuctions.get(code);
      if (!auction || auction.phase !== 'bidding') return;

      const bidAmount = parseInt(amount, 10);
      if (isNaN(bidAmount) || bidAmount < 1 || bidAmount <= auction.highBid) return;

      // Don't allow a player to outbid themselves
      if (auction.highBidderId === participantId) return;

      const draftResult = await db.query('SELECT * FROM drafts WHERE room_code = $1', [code]);
      const draft = draftResult.rows[0];
      if (!draft || draft.status !== 'active') return;

      // Get bidder info with picks count
      const bidderResult = await db.query(
        `SELECT dp.*, COUNT(pick.id)::int AS picks_count
         FROM draft_participants dp
         LEFT JOIN draft_picks pick ON pick.participant_id = dp.id
         WHERE dp.id = $1
         GROUP BY dp.id`,
        [participantId]
      );
      const bidder = bidderResult.rows[0];
      if (!bidder || bidder.draft_id !== draft.id) return;

      // Can't bid if roster is full
      if (bidder.picks_count >= draft.num_rounds) return;

      // Enforce budget constraint: keep $1 per remaining slot after this one
      const itemsStillNeeded = draft.num_rounds - bidder.picks_count;
      const maxAllowed = bidder.budget_remaining - (itemsStillNeeded - 1);
      if (bidAmount > maxAllowed) return;

      // Update in-memory auction state
      auction.highBid = bidAmount;
      auction.highBidderId = participantId;
      auction.timerStartedAt = Date.now();
      auction.timerDuration = draft.seconds_per_bid * 1000;

      // Reset bid timer (anti-snipe: every new bid resets the clock)
      startTimer(code, draft.seconds_per_bid, () => {
        resolveAuction(code, draft.id, auction.nominationNumber);
      });

      io.to(code).emit('bid_placed', {
        participantId,
        displayName: bidder.display_name,
        amount: bidAmount,
        timerSeconds: draft.seconds_per_bid,
      });
    } catch (err) {
      console.error('Error placing bid:', err);
    }
  });

  // ─── disconnect ───────────────────────────────────────────────────────────

  socket.on('disconnect', () => {
    // Socket.io removes socket from rooms on disconnect.
    // Server-side timers and auction state continue independently.
  });
};
