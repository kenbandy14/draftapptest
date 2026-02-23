import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Home from './pages/Home.jsx';
import CreateDraft from './pages/CreateDraft.jsx';
import Lobby from './pages/Lobby.jsx';
import DraftRoom from './pages/DraftRoom.jsx';
import Results from './pages/Results.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/create" element={<CreateDraft />} />
        <Route path="/draft/:code" element={<Lobby />} />
        <Route path="/draft/:code/room" element={<DraftRoom />} />
        <Route path="/draft/:code/results" element={<Results />} />
      </Routes>
    </BrowserRouter>
  );
}
