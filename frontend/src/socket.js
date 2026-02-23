import { io } from 'socket.io-client';

const URL = import.meta.env.PROD
  ? window.location.origin   // production: same origin as Express
  : undefined;               // dev: Vite proxy handles it

const socket = io(URL, {
  autoConnect: false, // connect explicitly when entering a room
});

export default socket;
