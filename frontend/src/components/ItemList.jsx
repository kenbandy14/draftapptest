import { useState } from 'react';

export default function ItemList({ items, isMyTurn, onPickItem, isAuction, onNominateItem }) {
  const [search, setSearch] = useState('');

  const available = items.filter(
    (item) => !item.is_drafted && item.name.toLowerCase().includes(search.toLowerCase())
  );
  const drafted = items.filter((item) => item.is_drafted);

  return (
    <div className="card">
      <div className="flex justify-between items-center mb-2">
        <h2>Available Items</h2>
        <span className="text-muted text-sm">{items.length - drafted.length} remaining</span>
      </div>

      {isMyTurn && !isAuction && (
        <div className="banner banner-success mb-2" style={{ fontSize: '0.875rem' }}>
          Select an item to draft it.
        </div>
      )}

      {isMyTurn && isAuction && (
        <div className="banner banner-success mb-2" style={{ fontSize: '0.875rem' }}>
          Select an item to nominate it for auction.
        </div>
      )}

      <input
        type="text"
        placeholder="Search items…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ marginBottom: '0.75rem' }}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: 320, overflowY: 'auto' }}>
        {available.length === 0 && (
          <p className="text-muted text-sm text-center" style={{ padding: '1rem 0' }}>
            {search ? 'No items match your search.' : 'No items available.'}
          </p>
        )}
        {available.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between"
            style={{
              padding: '0.5rem 0.75rem',
              background: 'var(--surface2)',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--border)',
            }}
          >
            <span style={{ fontSize: '0.9rem' }}>{item.name}</span>
            {isMyTurn && !isAuction && (
              <button
                className="btn btn-primary btn-sm"
                onClick={() => onPickItem(item.id)}
              >
                Draft
              </button>
            )}
            {isMyTurn && isAuction && (
              <button
                className="btn btn-warning btn-sm"
                onClick={() => onNominateItem(item.id)}
              >
                Nominate
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
