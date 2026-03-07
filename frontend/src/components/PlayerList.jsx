export default function PlayerList({ participants, currentPickerId, myParticipantId, isAuction, picks, numRounds }) {
  return (
    <div className="card">
      <h3 className="mb-2">Players</h3>
      <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        {participants.map((p) => {
          const isCurrent = p.id === currentPickerId;
          const isMe = p.id === myParticipantId;

          // Auction-specific stats
          const picksCount = isAuction && picks
            ? picks.filter((pick) => pick.participant_id === p.id).length
            : null;
          const slotsLeft = isAuction && numRounds != null && picksCount != null
            ? numRounds - picksCount
            : null;

          return (
            <li
              key={p.id}
              style={{
                padding: '0.5rem 0.75rem',
                borderRadius: 'var(--radius)',
                background: isCurrent ? 'rgba(108, 99, 255, 0.15)' : 'var(--surface2)',
                border: isCurrent ? '1px solid var(--primary)' : '1px solid transparent',
                fontSize: '0.875rem',
              }}
            >
              <div className="flex items-center justify-between">
                <span style={{ fontWeight: isCurrent ? 700 : 400 }}>
                  {isCurrent && <span style={{ color: 'var(--primary)', marginRight: 4 }}>▶</span>}
                  {p.display_name}
                </span>
                {isAuction ? (
                  <span style={{ fontWeight: 600, color: 'var(--success)', fontSize: '0.85rem' }}>
                    ${p.budget_remaining ?? '—'}
                  </span>
                ) : (
                  <span className="text-muted" style={{ fontSize: '0.75rem' }}>#{p.pick_order}</span>
                )}
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.2rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {p.is_host && <span className="badge badge-primary" style={{ fontSize: '0.65rem' }}>Host</span>}
                {isMe && <span className="text-muted" style={{ fontSize: '0.75rem' }}>(you)</span>}
                {isCurrent && !isAuction && <span style={{ fontSize: '0.75rem', color: 'var(--primary)' }}>Picking now</span>}
                {isCurrent && isAuction && <span style={{ fontSize: '0.75rem', color: 'var(--primary)' }}>Nominating</span>}
                {isAuction && slotsLeft != null && (
                  <span className="text-muted" style={{ fontSize: '0.7rem', marginLeft: 'auto' }}>
                    {slotsLeft} slot{slotsLeft !== 1 ? 's' : ''} left
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
