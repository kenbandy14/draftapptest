import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import socket from '../socket.js';

export default function Lobby() {
  const { code } = useParams();
  const navigate = useNavigate();
  const roomCode = code.toUpperCase();

  const [draft, setDraft] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [participantId, setParticipantId] = useState(null);
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);

  // On mount: fetch draft state and check localStorage for existing participantId
  useEffect(() => {
    const stored = localStorage.getItem(`participant_${roomCode}`);

    const init = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/drafts/${roomCode}`);
        if (!res.ok) { setError('Draft not found.'); return; }
        const data = await res.json();

        if (data.draft.status === 'complete') {
          navigate(`/draft/${roomCode}/results`);
          return;
        }
        if (data.draft.status === 'active') {
          if (stored) {
            navigate(`/draft/${roomCode}/room`);
            return;
          }
          setError('This draft has already started.');
          setDraft(data.draft);
          setParticipants(data.participants);
          return;
        }

        setDraft(data.draft);
        setParticipants(data.participants);
      } catch {
        setError('Could not reach the server.');
      } finally {
        setLoading(false);
      }
    };

    init();
  }, [roomCode, navigate]);

  // Connect socket once we have a participantId
  useEffect(() => {
    if (!participantId) return;

    if (!socket.connected) socket.connect();

    socket.emit('join_room', { roomCode, participantId });

    const onRoomState = (state) => {
      setDraft(state.draft);
      setParticipants(state.participants);
      if (state.draft.status === 'active') navigate(`/draft/${roomCode}/room`);
    };

    const onParticipantJoined = ({ participant }) => {
      setParticipants((prev) => {
        if (prev.find((p) => p.id === participant.id)) return prev;
        return [...prev, participant];
      });
    };

    const onDraftStarted = () => {
      navigate(`/draft/${roomCode}/room`);
    };

    socket.on('room_state', onRoomState);
    socket.on('participant_joined', onParticipantJoined);
    socket.on('draft_started', onDraftStarted);

    return () => {
      socket.off('room_state', onRoomState);
      socket.off('participant_joined', onParticipantJoined);
      socket.off('draft_started', onDraftStarted);
    };
  }, [participantId, roomCode, navigate]);

  // Check localStorage for stored participantId after draft is loaded
  useEffect(() => {
    if (!draft) return;
    const stored = localStorage.getItem(`participant_${roomCode}`);
    if (stored) setParticipantId(stored);
  }, [draft, roomCode]);

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setError('');
    setJoining(true);

    try {
      const res = await fetch(`/api/drafts/${roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: displayName.trim() }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || 'Failed to join.');
        return;
      }

      const data = await res.json();
      localStorage.setItem(`participant_${roomCode}`, data.participantId);
      setParticipantId(data.participantId);

      socket.emit('join_room', { roomCode, participantId: data.participantId });
    } catch {
      setError('Could not reach the server.');
    } finally {
      setJoining(false);
    }
  };

  const handleStartDraft = () => {
    socket.emit('start_draft', { roomCode, participantId });
  };

  const myParticipant = participants.find((p) => p.id === participantId);
  const isHost = myParticipant?.is_host;
  const isFull = draft && participants.length >= draft.num_players;
  const canStart = isHost && isFull;
  const isAuction = draft?.draft_type === 'auction';

  if (loading) {
    return <div className="page text-center text-muted">Loading…</div>;
  }

  if (error && !draft) {
    return (
      <div className="page" style={{ maxWidth: 480 }}>
        <div className="banner banner-error">{error}</div>
        <button className="btn btn-ghost" onClick={() => navigate('/')}>← Home</button>
      </div>
    );
  }

  return (
    <div className="page" style={{ maxWidth: 520 }}>
      {draft && (
        <>
          <div className="text-center mb-2">
            <p className="text-muted text-sm mb-1">Room Code</p>
            <div className="room-code">{roomCode}</div>
            <p className="text-muted text-sm mt-1">Share this code so others can join</p>
          </div>

          <div className="card mb-2">
            <div className="flex items-center gap-2 mb-1">
              <h2>{draft.name}</h2>
              <span className={`badge ${isAuction ? 'badge-warning' : 'badge-primary'}`}>
                {isAuction ? '🔨 Auction' : '🐍 Snake'}
              </span>
            </div>
            <div className="flex gap-2 text-sm text-muted" style={{ flexWrap: 'wrap' }}>
              <span>{draft.num_rounds} {isAuction ? 'roster slots' : 'rounds'}</span>
              <span>·</span>
              <span>{draft.num_players} players</span>
              {isAuction ? (
                <>
                  <span>·</span>
                  <span>${draft.budget_per_player} budget</span>
                  <span>·</span>
                  <span>{draft.seconds_per_nomination}s to nominate</span>
                  <span>·</span>
                  <span>{draft.seconds_per_bid}s bid timer</span>
                </>
              ) : (
                <>
                  <span>·</span>
                  <span>{draft.seconds_per_pick}s per pick</span>
                </>
              )}
            </div>
          </div>

          {error && <div className="banner banner-error">{error}</div>}

          {/* Name entry form — only if not yet joined */}
          {!myParticipant && draft.status === 'lobby' && (
            <div className="card mb-2">
              <h3 className="mb-2">Join this draft</h3>
              <form onSubmit={handleJoin} className="flex gap-1">
                <input
                  type="text"
                  placeholder="Your display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={50}
                />
                <button className="btn btn-primary" type="submit" disabled={joining || !displayName.trim()}>
                  {joining ? '…' : 'Join'}
                </button>
              </form>
            </div>
          )}

          {/* Player list */}
          <div className="card mb-2">
            <div className="flex justify-between items-center mb-2">
              <h3>Players ({participants.length} / {draft.num_players})</h3>
              {!isFull && <span className="badge badge-warning">Waiting for players</span>}
              {isFull && <span className="badge badge-success">Ready</span>}
            </div>
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {participants.map((p) => (
                <li key={p.id} className="flex items-center gap-1" style={{
                  background: 'var(--surface2)',
                  padding: '0.5rem 0.75rem',
                  borderRadius: 'var(--radius)',
                }}>
                  <span style={{ flex: 1 }}>{p.display_name}</span>
                  {p.is_host && <span className="badge badge-primary">Host</span>}
                  {p.id === participantId && <span className="text-muted text-sm">(you)</span>}
                  <span className="text-muted text-sm">#{p.pick_order}</span>
                </li>
              ))}
              {Array.from({ length: draft.num_players - participants.length }).map((_, i) => (
                <li key={`empty-${i}`} style={{
                  background: 'var(--surface2)',
                  padding: '0.5rem 0.75rem',
                  borderRadius: 'var(--radius)',
                  color: 'var(--text-muted)',
                  fontStyle: 'italic',
                }}>
                  Waiting for player…
                </li>
              ))}
            </ul>
          </div>

          {/* Start button (host only) */}
          {myParticipant && (
            <div className="text-center">
              {isHost ? (
                <button
                  className="btn btn-success btn-lg"
                  style={{ width: '100%' }}
                  onClick={handleStartDraft}
                  disabled={!canStart}
                >
                  {canStart
                    ? `Start ${isAuction ? 'Auction' : 'Draft'}`
                    : `Waiting for ${draft.num_players - participants.length} more player(s)…`}
                </button>
              ) : (
                <p className="text-muted">Waiting for the host to start the draft…</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
