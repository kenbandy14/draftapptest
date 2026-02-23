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

  return (
    <div className="page-wide">
      <div className="flex justify-between items-center mb-2">
        <div>
          <div className="badge badge-success mb-1">Draft Complete</div>
          <h1>{draft.name}</h1>
          <p className="text-muted text-sm">
            {draft.num_rounds} rounds · {draft.num_players} players · {picks.length} total picks
          </p>
        </div>
        <button className="btn btn-ghost" onClick={() => navigate('/')}>← Home</button>
      </div>

      <div className="card mb-2">
        <h2 className="mb-2">Final Draft Board</h2>
        <DraftBoard
          participants={participants}
          picks={picks}
          numRounds={draft.num_rounds}
          currentPickerId={null}
          myParticipantId={null}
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
              <span className="text-muted text-sm">Rd {pick.round}</span>
              <span style={{ flex: 1, fontWeight: 600 }}>{pick.item_name}</span>
              <span className="text-muted">{pick.display_name}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
