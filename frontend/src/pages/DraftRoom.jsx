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

  // ─── Common state ──────────────────────────────────────────────────────────
  const [draft, setDraft] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [items, setItems] = useState([]);
  const [picks, setPicks] = useState([]);
  const [timeRemaining, setTimeRemaining] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notification, setNotification] = useState(null);

  // ─── Snake-specific state ──────────────────────────────────────────────────
  const [currentPickerId, setCurrentPickerId] = useState(null);

  // ─── Auction-specific state ────────────────────────────────────────────────
  const [auctionPhase, setAuctionPhase] = useState(null); // 'nominating' | 'bidding'
  const [nominatorId, setNominatorId] = useState(null);
  const [auctionItem, setAuctionItem] = useState(null);   // { id, name }
  const [highBid, setHighBid] = useState(0);
  const [highBidderId, setHighBidderId] = useState(null);
  const [bidInput, setBidInput] = useState('');

  const showNotification = (msg, duration = 4000) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), duration);
  };

  useEffect(() => {
    if (!socket.connected) socket.connect();

    socket.emit('join_room', { roomCode, participantId });

    const onRoomState = (state) => {
      setDraft(state.draft);
      setParticipants(state.participants);
      setItems(state.items);
      setPicks(state.picks);
      setLoading(false);

      if (state.draft.status === 'complete') {
        navigate(`/draft/${roomCode}/results`);
        return;
      }

      // Restore auction state for reconnecting players
      if (state.draft.draft_type === 'auction' && state.currentAuction) {
        const ca = state.currentAuction;
        setAuctionPhase(ca.phase);
        setNominatorId(ca.nominatorId);
        if (ca.phase === 'bidding') {
          setAuctionItem({ id: ca.itemId, name: ca.itemName });
          setHighBid(ca.highBid || 0);
          setHighBidderId(ca.highBidderId);
        }
        if (ca.timerRemaining != null) setTimeRemaining(ca.timerRemaining);
      }

      // Restore snake state for reconnecting players
      if (state.draft.draft_type !== 'auction' && state.draft.status === 'active' && state.draft.current_pick_number > 0) {
        const { pickOrder } = computePickerForOverall(state.draft.current_pick_number, state.draft.num_players);
        const picker = state.participants.find((p) => p.pick_order === pickOrder);
        setCurrentPickerId(picker?.id ?? null);
      }
    };

    // ─── Snake events ────────────────────────────────────────────────────────
    const onPickMade = ({ pick, nextPickerId, timerSeconds }) => {
      setPicks((prev) => [...prev, pick]);
      setItems((prev) =>
        prev.map((item) => item.id === pick.item_id ? { ...item, is_drafted: true } : item)
      );
      setCurrentPickerId(nextPickerId);
      setTimeRemaining(timerSeconds);
      setNotification(null);
    };

    const onAutoPicked = ({ participantName, itemName }) => {
      showNotification(`${participantName}'s time ran out — auto-picked "${itemName}"`);
    };

    // ─── Auction events ──────────────────────────────────────────────────────
    const onDraftStarted = ({ draftType }) => {
      // Auction: wait for nomination_phase. Snake: wait for pick_made/timer_tick.
    };

    const onNominationPhase = ({ nominatorId: nid, timerSeconds }) => {
      setAuctionPhase('nominating');
      setNominatorId(nid);
      setAuctionItem(null);
      setHighBid(0);
      setHighBidderId(null);
      setBidInput('');
      setTimeRemaining(timerSeconds);
    };

    const onItemNominated = ({ item, nominatorId: nid, timerSeconds }) => {
      setAuctionPhase('bidding');
      setAuctionItem(item);
      setNominatorId(nid);
      setHighBid(0);
      setHighBidderId(null);
      setBidInput('');
      setTimeRemaining(timerSeconds);
    };

    const onBidPlaced = ({ participantId: bidderId, displayName, amount, timerSeconds }) => {
      setHighBid(amount);
      setHighBidderId(bidderId);
      setTimeRemaining(timerSeconds);
    };

    const onAuctionWon = ({ pick, winnerId, winAmount, winnerBudgetRemaining }) => {
      setPicks((prev) => [...prev, pick]);
      setItems((prev) =>
        prev.map((item) => item.id === pick.item_id ? { ...item, is_drafted: true } : item)
      );
      setParticipants((prev) =>
        prev.map((p) => p.id === winnerId ? { ...p, budget_remaining: winnerBudgetRemaining } : p)
      );
      setAuctionPhase(null);
      setAuctionItem(null);
      showNotification(`${pick.display_name} won "${pick.item_name}" for $${winAmount}!`);
    };

    const onAutoNominated = ({ itemName, nominatorId: nid }) => {
      const nominator = participants.find((p) => p.id === nid);
      showNotification(`Time's up — "${itemName}" was auto-nominated${nominator ? ` for ${nominator.display_name}` : ''}!`);
    };

    const onTimerTick = ({ secondsRemaining }) => {
      setTimeRemaining(secondsRemaining);
    };

    const onDraftComplete = () => {
      navigate(`/draft/${roomCode}/results`);
    };

    socket.on('room_state', onRoomState);
    socket.on('draft_started', onDraftStarted);
    socket.on('pick_made', onPickMade);
    socket.on('auto_picked', onAutoPicked);
    socket.on('nomination_phase', onNominationPhase);
    socket.on('item_nominated', onItemNominated);
    socket.on('bid_placed', onBidPlaced);
    socket.on('auction_won', onAuctionWon);
    socket.on('auto_nominated', onAutoNominated);
    socket.on('timer_tick', onTimerTick);
    socket.on('draft_complete', onDraftComplete);

    return () => {
      socket.off('room_state', onRoomState);
      socket.off('draft_started', onDraftStarted);
      socket.off('pick_made', onPickMade);
      socket.off('auto_picked', onAutoPicked);
      socket.off('nomination_phase', onNominationPhase);
      socket.off('item_nominated', onItemNominated);
      socket.off('bid_placed', onBidPlaced);
      socket.off('auction_won', onAuctionWon);
      socket.off('auto_nominated', onAutoNominated);
      socket.off('timer_tick', onTimerTick);
      socket.off('draft_complete', onDraftComplete);
    };
  }, [roomCode, participantId, navigate]);

  // ─── Snake actions ─────────────────────────────────────────────────────────
  const handlePickItem = (itemId) => {
    socket.emit('make_pick', { roomCode, participantId, itemId });
  };

  // ─── Auction actions ───────────────────────────────────────────────────────
  const handleNominateItem = (itemId) => {
    socket.emit('nominate_item', { roomCode, participantId, itemId });
  };

  const handlePlaceBid = () => {
    const amount = parseInt(bidInput, 10);
    if (!amount || amount < 1) return;
    socket.emit('place_bid', { roomCode, participantId, amount });
  };

  // ─── Loading / not found ───────────────────────────────────────────────────
  if (loading) return <div className="page text-center text-muted">Connecting to draft…</div>;
  if (!draft) return <div className="page text-center text-muted">Draft not found.</div>;

  const myParticipant = participants.find((p) => p.id === participantId);
  const isAuction = draft.draft_type === 'auction';

  // ─── Render ────────────────────────────────────────────────────────────────
  return isAuction
    ? <AuctionView
        draft={draft}
        participants={participants}
        items={items}
        picks={picks}
        participantId={participantId}
        myParticipant={myParticipant}
        auctionPhase={auctionPhase}
        nominatorId={nominatorId}
        auctionItem={auctionItem}
        highBid={highBid}
        highBidderId={highBidderId}
        bidInput={bidInput}
        setBidInput={setBidInput}
        timeRemaining={timeRemaining}
        notification={notification}
        onNominateItem={handleNominateItem}
        onPlaceBid={handlePlaceBid}
      />
    : <SnakeView
        draft={draft}
        participants={participants}
        items={items}
        picks={picks}
        participantId={participantId}
        myParticipant={myParticipant}
        currentPickerId={currentPickerId}
        timeRemaining={timeRemaining}
        notification={notification}
        onPickItem={handlePickItem}
      />;
}

// ─── Snake Draft View ──────────────────────────────────────────────────────────

function SnakeView({ draft, participants, items, picks, participantId, myParticipant, currentPickerId, timeRemaining, notification, onPickItem }) {
  const isMyTurn = currentPickerId === participantId;
  const currentPicker = participants.find((p) => p.id === currentPickerId);
  const overallPick = draft.current_pick_number;
  const totalPicks = draft.num_rounds * draft.num_players;

  return (
    <div className="page-wide">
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

      {notification && <div className="banner banner-info mb-2">{notification}</div>}
      {isMyTurn && <div className="banner banner-success mb-2">It's your turn! Select an item below.</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: '1rem', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <DraftBoard
            participants={participants}
            picks={picks}
            numRounds={draft.num_rounds}
            currentPickerId={currentPickerId}
            myParticipantId={participantId}
            isAuction={false}
          />
          <ItemList
            items={items}
            isMyTurn={isMyTurn}
            onPickItem={onPickItem}
          />
        </div>
        <div>
          <PlayerList
            participants={participants}
            currentPickerId={currentPickerId}
            myParticipantId={participantId}
            isAuction={false}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Auction Draft View ────────────────────────────────────────────────────────

function AuctionView({
  draft, participants, items, picks,
  participantId, myParticipant,
  auctionPhase, nominatorId, auctionItem,
  highBid, highBidderId,
  bidInput, setBidInput,
  timeRemaining, notification,
  onNominateItem, onPlaceBid,
}) {
  const nominator = participants.find((p) => p.id === nominatorId);
  const highBidder = participants.find((p) => p.id === highBidderId);
  const isMyNomination = nominatorId === participantId;
  const isHighBidder = highBidderId === participantId;

  // Compute my bid constraints
  const myPicksCount = picks.filter((p) => p.participant_id === participantId).length;
  const myBudget = myParticipant?.budget_remaining ?? 0;
  const itemsStillNeeded = draft.num_rounds - myPicksCount;
  const myMaxBid = itemsStillNeeded > 0 ? myBudget - (itemsStillNeeded - 1) : 0;
  const minNextBid = highBid + 1;
  const canBid = auctionPhase === 'bidding' && myParticipant && itemsStillNeeded > 0 && !isHighBidder && myMaxBid >= minNextBid;

  const bidAmount = parseInt(bidInput, 10);
  const isValidBid = !isNaN(bidAmount) && bidAmount >= minNextBid && bidAmount <= myMaxBid;

  const totalPicks = draft.num_rounds * draft.num_players;
  const nominationCount = picks.length; // picks completed = nominations resolved

  return (
    <div className="page-wide">
      {/* Header */}
      <div className="flex justify-between items-center mb-2" style={{ padding: '0.5rem 0' }}>
        <div>
          <h1 style={{ fontSize: '1.3rem' }}>{draft.name}</h1>
          <p className="text-muted text-sm">
            Auction · Nomination {Math.min(nominationCount + 1, totalPicks)} of {totalPicks} ·{' '}
            {myParticipant ? `You are ${myParticipant.display_name}` : 'Spectating'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {myParticipant && (
            <div className="text-sm" style={{ textAlign: 'right' }}>
              <div className="text-muted">Your budget</div>
              <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--success)' }}>
                ${myBudget}
              </div>
              <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                {itemsStillNeeded} slot{itemsStillNeeded !== 1 ? 's' : ''} left · max bid ${myMaxBid}
              </div>
            </div>
          )}
          <Timer secondsRemaining={timeRemaining} isMyTurn={isMyNomination || canBid} />
        </div>
      </div>

      {/* Notifications */}
      {notification && <div className="banner banner-info mb-2">{notification}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: '1rem', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>

          {/* Nomination phase */}
          {auctionPhase === 'nominating' && (
            <div className="card">
              <div className="flex justify-between items-center mb-2">
                <h2>Nomination Phase</h2>
                {nominator && (
                  <span className="badge badge-primary">{isMyNomination ? 'Your turn!' : `${nominator.display_name}'s turn`}</span>
                )}
              </div>
              {isMyNomination ? (
                <div className="banner banner-success" style={{ fontSize: '0.875rem' }}>
                  Select an item below to nominate it for auction.
                </div>
              ) : (
                <p className="text-muted text-sm">
                  Waiting for {nominator?.display_name ?? 'a player'} to nominate an item…
                </p>
              )}
            </div>
          )}

          {/* Bidding phase: item on the block */}
          {auctionPhase === 'bidding' && auctionItem && (
            <div className="card">
              <div className="flex justify-between items-center mb-1">
                <h2>On the Block</h2>
                {nominator && <span className="text-muted text-sm">Nominated by {nominator.display_name}</span>}
              </div>

              <div style={{
                fontSize: '1.4rem',
                fontWeight: 700,
                padding: '0.75rem',
                background: 'var(--surface2)',
                borderRadius: 'var(--radius)',
                marginBottom: '1rem',
              }}>
                {auctionItem.name}
              </div>

              {highBid > 0 ? (
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <span className="text-muted text-sm">Current high bid</span>
                    <div style={{ fontWeight: 700, fontSize: '1.2rem', color: 'var(--primary)' }}>
                      ${highBid}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="text-muted text-sm">Held by</span>
                    <div style={{ fontWeight: 600, color: isHighBidder ? 'var(--success)' : 'var(--text)' }}>
                      {isHighBidder ? 'You!' : (highBidder?.display_name ?? '—')}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-muted text-sm mb-2">No bids yet — minimum $1</p>
              )}

              {/* Winning message */}
              {isHighBidder && (
                <div className="banner banner-success mb-2" style={{ fontSize: '0.875rem' }}>
                  You're winning! Hold at ${highBid} or your bid will be outbid.
                </div>
              )}

              {/* Bid input */}
              {myParticipant && !isHighBidder && (
                <div>
                  {canBid ? (
                    <div>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          min={minNextBid}
                          max={myMaxBid}
                          value={bidInput}
                          onChange={(e) => setBidInput(e.target.value)}
                          placeholder={`$${minNextBid}`}
                          onKeyDown={(e) => { if (e.key === 'Enter' && isValidBid) onPlaceBid(); }}
                          style={{ flex: 1 }}
                        />
                        <button
                          className="btn btn-primary"
                          onClick={onPlaceBid}
                          disabled={!isValidBid}
                        >
                          Place Bid
                        </button>
                      </div>
                      <p className="text-muted text-sm" style={{ marginTop: '0.3rem' }}>
                        Min: ${minNextBid} · Max: ${myMaxBid} (keeping $1 × {itemsStillNeeded - 1} for remaining slots)
                      </p>
                    </div>
                  ) : itemsStillNeeded === 0 ? (
                    <p className="text-muted text-sm">Your roster is full — you cannot bid.</p>
                  ) : myMaxBid < minNextBid ? (
                    <p className="text-muted text-sm">
                      Insufficient budget to bid (need ${minNextBid}, max allowed ${myMaxBid}).
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* Draft board (shows all wins so far) */}
          <DraftBoard
            participants={participants}
            picks={picks}
            numRounds={draft.num_rounds}
            currentPickerId={null}
            myParticipantId={participantId}
            isAuction={true}
          />

          {/* Item list (nomination phase: shows nominate buttons; bidding phase: read-only) */}
          <ItemList
            items={items}
            isMyTurn={auctionPhase === 'nominating' && isMyNomination}
            onNominateItem={onNominateItem}
            isAuction={true}
          />
        </div>

        {/* Sidebar */}
        <div>
          <PlayerList
            participants={participants}
            currentPickerId={nominatorId}
            myParticipantId={participantId}
            isAuction={true}
            picks={picks}
            numRounds={draft.num_rounds}
          />
        </div>
      </div>
    </div>
  );

}
