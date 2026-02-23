export default function Timer({ secondsRemaining, isMyTurn }) {
  if (secondsRemaining === null || secondsRemaining === undefined) return null;

  const isUrgent = secondsRemaining <= 10;
  const isCritical = secondsRemaining <= 5;

  const color = isCritical
    ? 'var(--danger)'
    : isUrgent
    ? 'var(--warning)'
    : isMyTurn
    ? 'var(--success)'
    : 'var(--text-muted)';

  // Progress: full circle = secondsRemaining / total is unknown here, so just show number
  return (
    <div style={{
      width: 56,
      height: 56,
      borderRadius: '50%',
      border: `3px solid ${color}`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontWeight: 700,
      fontSize: '1.1rem',
      color,
      transition: 'color 0.3s, border-color 0.3s',
      flexShrink: 0,
    }}>
      {secondsRemaining}
    </div>
  );
}
