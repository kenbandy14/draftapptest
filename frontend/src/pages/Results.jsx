import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import DraftBoard from '../components/DraftBoard.jsx';

export default function Results() {
  const { code } = useParams();
  const navigate = useNavigate();
  const roomCode = code.toUpperCase();

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(`/api/drafts/${roomCode}`);
        if (!res.ok) { setError('Draft not found.'); return; }
        const data = await res.json();

        if (data.draft.status === 'active') {
          navigate(`/draft/${roomCode}/room`);
          return;
        }
        if (data.draft.status === 'lobby') {
          navigate(`/draft/${roomCode}`);
          return;
        }

        setState(data);
      } catch {
        setError('Could not load results.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [roomCode, navigate]);

  if (loading) return <div className="page text-center text-muted">Loading results…</div>;
  if (error) return <div className="page"><div className="banner banner-error">{error}</div></div>;
  if (!state) return null;

  const { draft, participants, picks } = state;
  const isAuction = draft.draft_type === 'auction';

  // For auction: compute total spent per participant
  const spentByParticipant = {};
  if (isAuction) {
    participants.forEach((p) => { spentByParticipant[p.id] = 0; });
    picks.forEach((pick) => {
      if (pick.participant_id && pick.bid_amount) {
        spentByParticipant[pick.participant_id] = (spentByParticipant[pick.participant_id] || 0) + pick.bid_amount;
      }
    });
  }

  return (
    <div className="page-wide">
      <div className="flex justify-between items-center mb-2">
        <div>
          <div className="badge badge-success mb-1">Draft Complete</div>
          <h1>{draft.name}</h1>
          <p className="text-muted text-sm">
            {isAuction ? '🔨 Auction' : '🐍 Snake'} · {draft.num_rounds} {isAuction ? 'roster slots' : 'rounds'} ·{' '}
            {draft.num_players} players · {picks.length} total picks
          </p>
        </div>
        <button className="btn btn-ghost" onClick={() => navigate('/')}>← Home</button>
      </div>

      {/* Auction summary: budget overview per player */}
      {isAuction && (
        <div className="card mb-2">
          <h2 className="mb-2">Budget Summary</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '0.75rem' }}>
            {participants.map((p) => {
              const spent = spentByParticipant[p.id] ?? 0;
              const remaining = draft.budget_per_player - spent;
              return (
                <div key={p.id} style={{
                  background: 'var(--surface2)',
                  borderRadius: 'var(--radius)',
                  padding: '0.75rem',
                }}>
                  <div style={{ fontWeight: 600, marginBottom: '0.25rem' }}>{p.display_name}</div>
                  <div className="text-sm text-muted">Spent: <strong style={{ color: 'var(--text)' }}>${spent}</strong></div>
                  <div className="text-sm text-muted">Remaining: <strong style={{ color: 'var(--success)' }}>${remaining}</strong></div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card mb-2">
        <h2 className="mb-2">Final Draft Board</h2>
        <DraftBoard
          participants={participants}
          picks={picks}
          numRounds={draft.num_rounds}
          currentPickerId={null}
          myParticipantId={null}
          isAuction={isAuction}
        />
      </div>

      <div className="card">
        <h2 className="mb-2">Pick History</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          {picks.map((pick) => (
            <div
              key={pick.id}
              className="flex items-center gap-2"
              style={{
                padding: '0.5rem 0.75rem',
                background: 'var(--surface2)',
                borderRadius: 'var(--radius)',
                fontSize: '0.9rem',
              }}
            >
              <span className="text-muted" style={{ minWidth: 24, textAlign: 'right', fontFamily: 'monospace' }}>
                {pick.overall_pick}.
              </span>
              {!isAuction && <span className="text-muted text-sm">Rd {pick.round}</span>}
              <span style={{ flex: 1, fontWeight: 600 }}>{pick.item_name}</span>
              {isAuction && pick.bid_amount != null && (
                <span style={{ fontWeight: 600, color: 'var(--primary)' }}>${pick.bid_amount}</span>
              )}
              <span className="text-muted">{pick.display_name}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
