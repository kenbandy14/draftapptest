require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');

const draftsRouter = require('./routes/drafts');
const registerDraftHandlers = require('./socket/draftHandler');

const app = express();
const server = http.createServer(app);

const isDev = process.env.NODE_ENV !== 'production';

const io = new Server(server, {
  cors: isDev
    ? { origin: 'http://localhost:5173', methods: ['GET', 'POST'] }
    : false,
});

if (isDev) {
  app.use(cors({ origin: 'http://localhost:5173' }));
}

app.use(express.json());

// REST API routes (must come before the catch-all)
app.use('/api/drafts', draftsRouter);

// Serve React frontend in production
const publicPath = path.join(__dirname, '..', 'public');
app.use(express.static(publicPath));
app.get('*', (req, res) => {
  res.sendFile(path.join(publicPath, 'index.html'));
});

// Socket.io — shared state across all connections
const activeTimers = new Map();   // roomCode → { timeout, interval }
const activeAuctions = new Map(); // roomCode → current auction state

io.on('connection', (socket) => {
  registerDraftHandlers(io, socket, activeTimers, activeAuctions);
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Draft app server running on port ${PORT}`);
});
