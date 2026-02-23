-- Draft App Schema
-- Run once against the database: psql $DATABASE_URL -f backend/src/schema.sql

CREATE TABLE IF NOT EXISTS drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code VARCHAR(8) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  num_rounds INTEGER NOT NULL,
  num_players INTEGER NOT NULL,
  seconds_per_pick INTEGER NOT NULL,
  status VARCHAR(20) DEFAULT 'lobby',
  current_pick_number INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS draft_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id UUID REFERENCES drafts(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  is_drafted BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS draft_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id UUID REFERENCES drafts(id) ON DELETE CASCADE,
  display_name VARCHAR(100) NOT NULL,
  pick_order INTEGER NOT NULL,
  is_host BOOLEAN DEFAULT FALSE,
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (draft_id, pick_order)
);

CREATE TABLE IF NOT EXISTS draft_picks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id UUID REFERENCES drafts(id) ON DELETE CASCADE,
  participant_id UUID REFERENCES draft_participants(id),
  item_id UUID REFERENCES draft_items(id),
  round INTEGER NOT NULL,
  pick_in_round INTEGER NOT NULL,
  overall_pick INTEGER NOT NULL,
  picked_at TIMESTAMPTZ DEFAULT NOW()
);
