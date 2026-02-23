import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function CreateDraft() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: '',
    hostName: '',
    numRounds: 5,
    numPlayers: 4,
    secondsPerPick: 60,
    itemsText: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const itemList = form.itemsText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const totalPicks = Number(form.numRounds) * Number(form.numPlayers);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.name.trim()) return setError('Draft name is required.');
    if (!form.hostName.trim()) return setError('Your display name is required.');
    if (form.numRounds < 1) return setError('Must have at least 1 round.');
    if (form.numPlayers < 2) return setError('Must have at least 2 players.');
    if (form.secondsPerPick < 5) return setError('Minimum 5 seconds per pick.');
    if (itemList.length < totalPicks) {
      return setError(
        `You need at least ${totalPicks} items for ${form.numRounds} rounds × ${form.numPlayers} players. You have ${itemList.length}.`
      );
    }

    setLoading(true);
    try {
      const res = await fetch('/api/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          hostName: form.hostName.trim(),
          numRounds: Number(form.numRounds),
          numPlayers: Number(form.numPlayers),
          secondsPerPick: Number(form.secondsPerPick),
          items: itemList,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        return setError(data.error || 'Failed to create draft.');
      }

      const data = await res.json();
      localStorage.setItem(`participant_${data.roomCode}`, data.participantId);
      navigate(`/draft/${data.roomCode}`);
    } catch {
      setError('Could not reach the server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 580 }}>
      <div className="flex items-center gap-2 mb-2">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>← Back</button>
        <h1>Create Draft</h1>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="card mb-2">
          <h2 className="mb-2">Settings</h2>

          <div className="form-group">
            <label>Draft Name</label>
            <input type="text" placeholder="e.g. Best Movies of 2024" value={form.name} onChange={set('name')} />
          </div>

          <div className="form-group">
            <label>Your Display Name</label>
            <input type="text" placeholder="Your name as team 1" value={form.hostName} onChange={set('hostName')} />
          </div>

          <div className="flex gap-2">
            <div className="form-group" style={{ flex: 1 }}>
              <label>Rounds</label>
              <input type="number" min={1} max={50} value={form.numRounds} onChange={set('numRounds')} />
            </div>
            <div className="form-group" style={{ flex: 1 }}>
              <label>Players / Teams</label>
              <input type="number" min={2} max={20} value={form.numPlayers} onChange={set('numPlayers')} />
            </div>
            <div className="form-group" style={{ flex: 1 }}>
              <label>Seconds / Pick</label>
              <input type="number" min={5} max={600} value={form.secondsPerPick} onChange={set('secondsPerPick')} />
            </div>
          </div>
        </div>

        <div className="card mb-2">
          <div className="flex justify-between items-center mb-1">
            <h2>Draft Items</h2>
            <span className="text-sm text-muted">
              {itemList.length} / {totalPicks} needed
              {itemList.length >= totalPicks && (
                <span style={{ color: 'var(--success)', marginLeft: '0.4rem' }}>✓</span>
              )}
            </span>
          </div>
          <p className="text-muted text-sm mb-1">One item per line. You need at least {totalPicks} items.</p>
          <textarea
            placeholder={"Item 1\nItem 2\nItem 3\n..."}
            value={form.itemsText}
            onChange={set('itemsText')}
            style={{ minHeight: 160 }}
          />
        </div>

        <button className="btn btn-primary btn-lg" style={{ width: '100%' }} type="submit" disabled={loading}>
          {loading ? 'Creating…' : 'Create Draft & Get Room Code'}
        </button>
      </form>
    </div>
  );
}
