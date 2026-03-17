import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { clearSession, loadSession, saveSession } from "./storage";
import AuthPage from "./pages/AuthPage";
import ChatPage from "./pages/ChatPage";
import JoinGroupPage from "./pages/JoinGroupPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";

export default function App() {
  const [session, setSession] = useState(loadSession());

  useEffect(() => {
    if (session) saveSession(session);
    else clearSession();
  }, [session]);

  return (
    <Routes>
      <Route
        path="/auth"
        element={
          session ? (
            <Navigate to="/chat" replace />
          ) : (
            <AuthPage onAuthSuccess={setSession} />
          )
        }
      />

      <Route
        path="/reset-password/:token"
        element={<ResetPasswordPage />}
      />

      <Route
        path="/join/:inviteToken"
        element={
          session ? (
            <JoinGroupPage session={session} />
          ) : (
            <AuthPage
              onAuthSuccess={setSession}
              title="Login to join group"
              subtitle="Sign in or register to accept this invite"
            />
          )
        }
      />

      <Route
        path="/chat"
        element={
          session ? (
            <ChatPage
              session={session}
              onLogout={() => setSession(null)}
              onSessionUpdate={setSession}
            />
          ) : (
            <Navigate to="/auth" replace />
          )
        }
      />

      <Route
        path="/chat/:conversationId"
        element={
          session ? (
            <ChatPage
              session={session}
              onLogout={() => setSession(null)}
              onSessionUpdate={setSession}
            />
          ) : (
            <Navigate to="/auth" replace />
          )
        }
      />

      <Route
        path="*"
        element={<Navigate to={session ? "/chat" : "/auth"} replace />}
      />
    </Routes>
  );
}