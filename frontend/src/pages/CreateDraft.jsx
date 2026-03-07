import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function CreateDraft() {
  const navigate = useNavigate();
  const [draftType, setDraftType] = useState('snake');
  const [form, setForm] = useState({
    name: '',
    hostName: '',
    numRounds: 5,
    numPlayers: 4,
    // Snake
    secondsPerPick: 60,
    // Auction
    budgetPerPlayer: 100,
    secondsPerNomination: 30,
    secondsPerBid: 15,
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

    if (draftType === 'snake') {
      if (form.secondsPerPick < 5) return setError('Minimum 5 seconds per pick.');
    } else {
      if (form.budgetPerPlayer < Number(form.numRounds)) {
        return setError(`Budget must be at least $${form.numRounds} (enough for all roster slots at $1 each).`);
      }
      if (form.secondsPerNomination < 5) return setError('Minimum 5 seconds for nomination timer.');
      if (form.secondsPerBid < 5) return setError('Minimum 5 seconds for bid timer.');
    }

    if (itemList.length < totalPicks) {
      return setError(
        `You need at least ${totalPicks} items for ${form.numRounds} ${draftType === 'auction' ? 'roster spots' : 'rounds'} × ${form.numPlayers} players. You have ${itemList.length}.`
      );
    }

    setLoading(true);
    try {
      const body = {
        name: form.name.trim(),
        hostName: form.hostName.trim(),
        numRounds: Number(form.numRounds),
        numPlayers: Number(form.numPlayers),
        items: itemList,
        draftType,
      };

      if (draftType === 'snake') {
        body.secondsPerPick = Number(form.secondsPerPick);
      } else {
        body.budgetPerPlayer = Number(form.budgetPerPlayer);
        body.secondsPerNomination = Number(form.secondsPerNomination);
        body.secondsPerBid = Number(form.secondsPerBid);
      }

      const res = await fetch('/api/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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

  const isAuction = draftType === 'auction';

  return (
    <div className="page" style={{ maxWidth: 580 }}>
      <div className="flex items-center gap-2 mb-2">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>← Back</button>
        <h1>Create Draft</h1>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      <form onSubmit={handleSubmit}>

        {/* Draft Type Selector */}
        <div className="card mb-2">
          <h2 className="mb-2">Draft Type</h2>
          <div className="flex gap-2">
            <button
              type="button"
              className={`btn ${draftType === 'snake' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ flex: 1 }}
              onClick={() => setDraftType('snake')}
            >
              🐍 Snake Draft
            </button>
            <button
              type="button"
              className={`btn ${draftType === 'auction' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ flex: 1 }}
              onClick={() => setDraftType('auction')}
            >
              🔨 Auction Draft
            </button>
          </div>
          <p className="text-muted text-sm mt-1">
            {isAuction
              ? 'Players nominate items and everyone bids. Highest bidder wins each item.'
              : 'Players take turns picking in a snake order (1→N→1→…).'}
          </p>
        </div>

        {/* Common settings */}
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
              <label>{isAuction ? 'Roster Size' : 'Rounds'}</label>
              <input type="number" min={1} max={50} value={form.numRounds} onChange={set('numRounds')} />
            </div>
            <div className="form-group" style={{ flex: 1 }}>
              <label>Players / Teams</label>
              <input type="number" min={2} max={20} value={form.numPlayers} onChange={set('numPlayers')} />
            </div>
          </div>

          {/* Snake-only settings */}
          {!isAuction && (
            <div className="form-group">
              <label>Seconds / Pick</label>
              <input type="number" min={5} max={600} value={form.secondsPerPick} onChange={set('secondsPerPick')} />
            </div>
          )}

          {/* Auction-only settings */}
          {isAuction && (
            <>
              <div className="form-group">
                <label>Budget per Player ($)</label>
                <input type="number" min={form.numRounds} max={10000} value={form.budgetPerPlayer} onChange={set('budgetPerPlayer')} />
                <p className="text-muted text-sm" style={{ marginTop: '0.25rem' }}>
                  Each player gets this amount to spend across all picks. Min $1 per roster slot reserved.
                </p>
              </div>
              <div className="flex gap-2">
                <div className="form-group" style={{ flex: 1 }}>
                  <label>Nomination Timer (s)</label>
                  <input type="number" min={5} max={300} value={form.secondsPerNomination} onChange={set('secondsPerNomination')} />
                  <p className="text-muted text-sm" style={{ marginTop: '0.25rem' }}>
                    Time to nominate an item
                  </p>
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label>Bid Timer (s)</label>
                  <input type="number" min={5} max={300} value={form.secondsPerBid} onChange={set('secondsPerBid')} />
                  <p className="text-muted text-sm" style={{ marginTop: '0.25rem' }}>
                    Resets with each new bid
                  </p>
                </div>
              </div>
            </>
          )}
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
          <p className="text-muted text-sm mb-1">
            One item per line. You need at least {totalPicks} items
            ({form.numRounds} {isAuction ? 'roster spots' : 'rounds'} × {form.numPlayers} players).
          </p>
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
