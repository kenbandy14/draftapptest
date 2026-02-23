import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function Home() {
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setError('');
    setLoading(true);

    try {
      const res = await fetch(`/api/drafts/${joinCode.trim().toUpperCase()}`);
      if (!res.ok) {
        setError('Room not found. Check the code and try again.');
        return;
      }
      const data = await res.json();
      if (data.draft.status === 'complete') {
        navigate(`/draft/${joinCode.trim().toUpperCase()}/results`);
      } else {
        navigate(`/draft/${joinCode.trim().toUpperCase()}`);
      }
    } catch {
      setError('Could not reach the server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 480 }}>
      <div className="text-center mt-4 mb-2">
        <h1 style={{ fontSize: '2.2rem', marginBottom: '0.4rem' }}>Draft App</h1>
        <p className="text-muted">Run a live snake draft for any topic</p>
      </div>

      <div className="card mt-4">
        <h2 className="mb-2">Host a new draft</h2>
        <p className="text-muted text-sm mb-2">
          Configure your items, rounds, and players — then share the room code.
        </p>
        <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={() => navigate('/create')}>
          Create Draft
        </button>
      </div>

      <div className="card mt-2">
        <h2 className="mb-2">Join a draft</h2>
        {error && <div className="banner banner-error">{error}</div>}
        <form onSubmit={handleJoin} className="flex gap-1">
          <input
            type="text"
            placeholder="Enter room code"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            maxLength={8}
            style={{ fontFamily: 'monospace', letterSpacing: '0.1em', fontSize: '1.1rem' }}
          />
          <button className="btn btn-ghost" type="submit" disabled={loading || !joinCode.trim()}>
            {loading ? '…' : 'Join'}
          </button>
        </form>
      </div>
    </div>
  );
}
