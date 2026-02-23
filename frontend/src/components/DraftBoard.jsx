export default function DraftBoard({ participants, picks, numRounds, currentPickerId, myParticipantId }) {
  // Build lookup: pickMap[participantId][round] = item_name
  const pickMap = {};
  picks.forEach((pick) => {
    if (!pickMap[pick.participant_id]) pickMap[pick.participant_id] = {};
    pickMap[pick.participant_id][pick.round] = pick.item_name;
  });

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{
        width: '100%',
        borderCollapse: 'collapse',
        fontSize: '0.875rem',
      }}>
        <thead>
          <tr>
            <th style={thStyle({ sticky: true })}>Team</th>
            {Array.from({ length: numRounds }, (_, i) => (
              <th key={i + 1} style={thStyle({})}>Rd {i + 1}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {participants.map((p) => {
            const isCurrentPicker = p.id === currentPickerId;
            const isMe = p.id === myParticipantId;
            return (
              <tr key={p.id} style={{
                background: isCurrentPicker
                  ? 'rgba(108, 99, 255, 0.1)'
                  : isMe
                  ? 'rgba(34, 197, 94, 0.05)'
                  : 'transparent',
              }}>
                <td style={{
                  ...tdStyle(),
                  fontWeight: 600,
                  position: 'sticky',
                  left: 0,
                  background: isCurrentPicker ? '#1e1b3a' : isMe ? '#141f18' : 'var(--surface)',
                  whiteSpace: 'nowrap',
                  borderRight: '2px solid var(--border)',
                }}>
                  {isCurrentPicker && <span style={{ color: 'var(--primary)', marginRight: 4 }}>▶</span>}
                  {p.display_name}
                  {isMe && <span className="text-muted text-sm" style={{ marginLeft: 4 }}>(you)</span>}
                </td>
                {Array.from({ length: numRounds }, (_, i) => (
                  <td key={i + 1} style={tdStyle()}>
                    {pickMap[p.id]?.[i + 1] ?? (
                      <span style={{ color: 'var(--border)' }}>—</span>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function thStyle({ sticky } = {}) {
  return {
    padding: '0.5rem 0.75rem',
    textAlign: 'left',
    fontWeight: 700,
    fontSize: '0.75rem',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    color: 'var(--text-muted)',
    borderBottom: '2px solid var(--border)',
    background: 'var(--surface)',
    whiteSpace: 'nowrap',
    ...(sticky ? { position: 'sticky', left: 0, zIndex: 1 } : {}),
  };
}

function tdStyle() {
  return {
    padding: '0.5rem 0.75rem',
    borderBottom: '1px solid var(--border)',
    verticalAlign: 'middle',
    whiteSpace: 'nowrap',
    maxWidth: 160,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };
}
