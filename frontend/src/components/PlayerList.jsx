export default function PlayerList({ participants, currentPickerId, myParticipantId }) {
  return (
    <div className="card">
      <h3 className="mb-2">Players</h3>
      <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        {participants.map((p) => {
          const isCurrent = p.id === currentPickerId;
          const isMe = p.id === myParticipantId;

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
                <span className="text-muted" style={{ fontSize: '0.75rem' }}>#{p.pick_order}</span>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.2rem', flexWrap: 'wrap' }}>
                {p.is_host && <span className="badge badge-primary" style={{ fontSize: '0.65rem' }}>Host</span>}
                {isMe && <span className="text-muted" style={{ fontSize: '0.75rem' }}>(you)</span>}
                {isCurrent && <span style={{ fontSize: '0.75rem', color: 'var(--primary)' }}>Picking now</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
