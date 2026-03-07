const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const db = require('../db');

// Helper: generate 8-char uppercase room code
function generateRoomCode() {
  return uuidv4().replace(/-/g, '').substring(0, 8).toUpperCase();
}

// Helper: fetch full draft state for a room code
async function getFullDraftState(roomCode) {
  const [draftResult, participantsResult, itemsResult, picksResult] = await Promise.all([
    db.query('SELECT * FROM drafts WHERE room_code = $1', [roomCode]),
    db.query(
      'SELECT * FROM draft_participants WHERE draft_id = (SELECT id FROM drafts WHERE room_code = $1) ORDER BY pick_order',
      [roomCode]
    ),
    db.query(
      'SELECT * FROM draft_items WHERE draft_id = (SELECT id FROM drafts WHERE room_code = $1) ORDER BY name',
      [roomCode]
    ),
    db.query(
      `SELECT dp.*, di.name AS item_name, dpart.display_name
       FROM draft_picks dp
       JOIN draft_items di ON dp.item_id = di.id
       JOIN draft_participants dpart ON dp.participant_id = dpart.id
       WHERE dp.draft_id = (SELECT id FROM drafts WHERE room_code = $1)
       ORDER BY dp.overall_pick`,
      [roomCode]
    ),
  ]);

  if (!draftResult.rows[0]) return null;

  return {
    draft: draftResult.rows[0],
    participants: participantsResult.rows,
    items: itemsResult.rows,
    picks: picksResult.rows,
  };
}

module.exports.getFullDraftState = getFullDraftState;

// POST /api/drafts — create a new draft
router.post('/', async (req, res) => {
  const {
    name, numRounds, numPlayers, items, hostName,
    // Snake-specific
    secondsPerPick,
    // Auction-specific
    draftType, budgetPerPlayer, secondsPerNomination, secondsPerBid,
  } = req.body;

  const type = draftType === 'auction' ? 'auction' : 'snake';

  // Common validation
  if (!name || !numRounds || !numPlayers || !items?.length || !hostName) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (numRounds < 1) return res.status(400).json({ error: 'Must have at least 1 round.' });
  if (numPlayers < 2) return res.status(400).json({ error: 'Must have at least 2 players.' });

  // Type-specific validation
  if (type === 'auction') {
    if (!budgetPerPlayer || budgetPerPlayer < numRounds) {
      return res.status(400).json({ error: `Budget must be at least $${numRounds} (enough for all roster slots at $1 each).` });
    }
    if (!secondsPerNomination || secondsPerNomination < 5) {
      return res.status(400).json({ error: 'Nomination timer must be at least 5 seconds.' });
    }
    if (!secondsPerBid || secondsPerBid < 5) {
      return res.status(400).json({ error: 'Bid timer must be at least 5 seconds.' });
    }
  } else {
    if (!secondsPerPick || secondsPerPick < 5) {
      return res.status(400).json({ error: 'Minimum 5 seconds per pick.' });
    }
  }

  const totalPicks = numRounds * numPlayers;
  const itemList = items.map((i) => (typeof i === 'string' ? i.trim() : i)).filter(Boolean);
  if (itemList.length < totalPicks) {
    return res.status(400).json({
      error: `Need at least ${totalPicks} items for ${numRounds} rounds with ${numPlayers} players`,
    });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Generate unique room code
    let roomCode;
    let attempts = 0;
    while (attempts < 5) {
      roomCode = generateRoomCode();
      const existing = await client.query('SELECT id FROM drafts WHERE room_code = $1', [roomCode]);
      if (!existing.rows[0]) break;
      attempts++;
    }

    // Insert draft
    const draftResult = await client.query(
      `INSERT INTO drafts
         (room_code, name, num_rounds, num_players, draft_type,
          seconds_per_pick, budget_per_player, seconds_per_nomination, seconds_per_bid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        roomCode, name, numRounds, numPlayers, type,
        type === 'snake' ? secondsPerPick : null,
        type === 'auction' ? budgetPerPlayer : null,
        type === 'auction' ? secondsPerNomination : null,
        type === 'auction' ? secondsPerBid : null,
      ]
    );
    const draft = draftResult.rows[0];

    // Insert all items
    const itemPlaceholders = itemList.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ');
    const itemParams = itemList.flatMap((itemName) => [draft.id, itemName]);
    await client.query(
      `INSERT INTO draft_items (draft_id, name) VALUES ${itemPlaceholders}`,
      itemParams
    );

    // Insert host as participant (pick_order = 1)
    const hostResult = await client.query(
      `INSERT INTO draft_participants (draft_id, display_name, pick_order, is_host)
       VALUES ($1, $2, 1, true) RETURNING *`,
      [draft.id, hostName.trim()]
    );

    await client.query('COMMIT');

    res.json({
      draftId: draft.id,
      roomCode: draft.room_code,
      participantId: hostResult.rows[0].id,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error creating draft:', err);
    res.status(500).json({ error: 'Failed to create draft' });
  } finally {
    client.release();
  }
});

// GET /api/drafts/:code — get full draft state
router.get('/:code', async (req, res) => {
  const { code } = req.params;
  try {
    const state = await getFullDraftState(code.toUpperCase());
    if (!state) return res.status(404).json({ error: 'Draft not found' });
    res.json(state);
  } catch (err) {
    console.error('Error fetching draft:', err);
    res.status(500).json({ error: 'Failed to fetch draft' });
  }
});

// POST /api/drafts/:code/join — join a draft lobby
router.post('/:code/join', async (req, res) => {
  const { code } = req.params;
  const { displayName, participantId } = req.body;

  if (!displayName?.trim()) {
    return res.status(400).json({ error: 'Display name is required' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const draftResult = await client.query(
      'SELECT * FROM drafts WHERE room_code = $1 FOR UPDATE',
      [code.toUpperCase()]
    );
    const draft = draftResult.rows[0];

    if (!draft) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Draft not found' });
    }

    if (draft.status !== 'lobby') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Draft has already started' });
    }

    // Check if participantId is a returning participant
    if (participantId) {
      const existing = await client.query(
        'SELECT * FROM draft_participants WHERE id = $1 AND draft_id = $2',
        [participantId, draft.id]
      );
      if (existing.rows[0]) {
        await client.query('ROLLBACK');
        return res.json({
          participantId: existing.rows[0].id,
          pickOrder: existing.rows[0].pick_order,
          returning: true,
        });
      }
    }

    const countResult = await client.query(
      'SELECT COUNT(*) FROM draft_participants WHERE draft_id = $1',
      [draft.id]
    );
    const currentCount = parseInt(countResult.rows[0].count);

    if (currentCount >= draft.num_players) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Draft is full' });
    }

    const pickOrder = currentCount + 1;

    const participantResult = await client.query(
      `INSERT INTO draft_participants (draft_id, display_name, pick_order)
       VALUES ($1, $2, $3) RETURNING *`,
      [draft.id, displayName.trim(), pickOrder]
    );

    await client.query('COMMIT');

    res.json({
      participantId: participantResult.rows[0].id,
      pickOrder: participantResult.rows[0].pick_order,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error joining draft:', err);
    res.status(500).json({ error: 'Failed to join draft' });
  } finally {
    client.release();
  }
});

module.exports = router;
module.exports.getFullDraftState = getFullDraftState;
