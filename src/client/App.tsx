import { lazy, Suspense } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";

const ChatPage = lazy(() => import("./pages/ChatPage"));
const LoopPage = lazy(() => import("./pages/LoopPage"));
const KnowledgePage = lazy(() => import("./pages/KnowledgePage"));

export default function App() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="app-brand">Claude Workspace</div>
        <nav className="app-nav">
          <NavLink to="/chat">Chat</NavLink>
          <NavLink to="/loop">Loop</NavLink>
          <NavLink to="/knowledge">Knowledge</NavLink>
        </nav>
      </header>
      <main className="app-main">
        <Suspense fallback={<div className="page-loading">読み込み中…</div>}>
          <Routes>
            <Route path="/" element={<Navigate to="/chat" replace />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/loop" element={<LoopPage />} />
            <Route path="/knowledge" element={<KnowledgePage />} />
            <Route path="*" element={<Navigate to="/chat" replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}
