import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import socket from '../socket.js';
import DraftBoard from '../components/DraftBoard.jsx';
import ItemList from '../components/ItemList.jsx';
import Timer from '../components/Timer.jsx';
import PlayerList from '../components/PlayerList.jsx';

function computePickerForOverall(overallPick, numPlayers) {
  const round = Math.ceil(overallPick / numPlayers);
  const positionInRound = (overallPick - 1) % numPlayers;
  const pickerIndex = round % 2 === 1
    ? positionInRound
    : numPlayers - 1 - positionInRound;
  return { pickOrder: pickerIndex + 1, round };
}

export default function DraftRoom() {
  const { code } = useParams();
  const navigate = useNavigate();
  const roomCode = code.toUpperCase();
  const participantId = localStorage.getItem(`participant_${roomCode}`);

  const [draft, setDraft] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [items, setItems] = useState([]);
  const [picks, setPicks] = useState([]);
  const [currentPickerId, setCurrentPickerId] = useState(null);
  const [timeRemaining, setTimeRemaining] = useState(null);
  const [autoPickMessage, setAutoPickMessage] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!socket.connected) socket.connect();

    socket.emit('join_room', { roomCode, participantId });

    const onRoomState = (state) => {
      setDraft(state.draft);
      setParticipants(state.participants);
      setItems(state.items);
      setPicks(state.picks);
      setLoading(false);

      if (state.draft.status === 'active' && state.draft.current_pick_number > 0) {
        const { pickOrder } = computePickerForOverall(
          state.draft.current_pick_number,
          state.draft.num_players
        );
        const picker = state.participants.find((p) => p.pick_order === pickOrder);
        setCurrentPickerId(picker?.id ?? null);
      }

      if (state.draft.status === 'complete') {
        navigate(`/draft/${roomCode}/results`);
      }
    };

    const onPickMade = ({ pick, nextPickerId, timerSeconds }) => {
      setPicks((prev) => [...prev, pick]);
      setItems((prev) =>
        prev.map((item) => item.id === pick.item_id ? { ...item, is_drafted: true } : item)
      );
      setCurrentPickerId(nextPickerId);
      setTimeRemaining(timerSeconds);
      setAutoPickMessage(null);
    };

    const onTimerTick = ({ secondsRemaining }) => {
      setTimeRemaining(secondsRemaining);
    };

    const onAutoPicked = ({ participantName, itemName }) => {
      setAutoPickMessage(`${participantName}'s time ran out — auto-picked "${itemName}"`);
      setTimeout(() => setAutoPickMessage(null), 4000);
    };

    const onDraftComplete = () => {
      navigate(`/draft/${roomCode}/results`);
    };

    socket.on('room_state', onRoomState);
    socket.on('pick_made', onPickMade);
    socket.on('timer_tick', onTimerTick);
    socket.on('auto_picked', onAutoPicked);
    socket.on('draft_complete', onDraftComplete);

    return () => {
      socket.off('room_state', onRoomState);
      socket.off('pick_made', onPickMade);
      socket.off('timer_tick', onTimerTick);
      socket.off('auto_picked', onAutoPicked);
      socket.off('draft_complete', onDraftComplete);
    };
  }, [roomCode, participantId, navigate]);

  const handlePickItem = (itemId) => {
    socket.emit('make_pick', { roomCode, participantId, itemId });
  };

  if (loading) {
    return <div className="page text-center text-muted">Connecting to draft…</div>;
  }

  if (!draft) {
    return <div className="page text-center text-muted">Draft not found.</div>;
  }

  const isMyTurn = currentPickerId === participantId;
  const currentPicker = participants.find((p) => p.id === currentPickerId);
  const myParticipant = participants.find((p) => p.id === participantId);
  const overallPick = draft.current_pick_number;
  const totalPicks = draft.num_rounds * draft.num_players;

  return (
    <div className="page-wide">
      {/* Header */}
      <div className="flex justify-between items-center mb-2" style={{ padding: '0.5rem 0' }}>
        <div>
          <h1 style={{ fontSize: '1.3rem' }}>{draft.name}</h1>
          <p className="text-muted text-sm">
            Pick {Math.min(overallPick, totalPicks)} of {totalPicks} ·{' '}
            {myParticipant ? `You are ${myParticipant.display_name}` : 'Spectating'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {currentPicker && (
            <div className="text-sm" style={{ textAlign: 'right' }}>
              <div className="text-muted">Now picking</div>
              <div style={{ fontWeight: 700, color: isMyTurn ? 'var(--success)' : 'var(--text)' }}>
                {isMyTurn ? 'You!' : currentPicker.display_name}
              </div>
            </div>
          )}
          <Timer secondsRemaining={timeRemaining} isMyTurn={isMyTurn} />
        </div>
      </div>

      {/* Auto-pick notification */}
      {autoPickMessage && (
        <div className="banner banner-info mb-2">{autoPickMessage}</div>
      )}

      {/* My turn banner */}
      {isMyTurn && (
        <div className="banner banner-success mb-2">
          It's your turn! Select an item below.
        </div>
      )}

      {/* Main layout: board + sidebar */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: '1rem', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Draft board */}
          <DraftBoard
            participants={participants}
            picks={picks}
            numRounds={draft.num_rounds}
            currentPickerId={currentPickerId}
            myParticipantId={participantId}
          />

          {/* Item list */}
          <ItemList
            items={items}
            isMyTurn={isMyTurn}
            onPickItem={handlePickItem}
          />
        </div>

        {/* Sidebar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <PlayerList
            participants={participants}
            currentPickerId={currentPickerId}
            myParticipantId={participantId}
          />
        </div>
      </div>
    </div>
  );
}
