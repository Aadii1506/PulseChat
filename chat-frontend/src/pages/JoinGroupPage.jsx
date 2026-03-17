import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { joinInvite, previewInvite } from "../api";

export default function JoinGroupPage({ session }) {
  const { inviteToken } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    previewInvite(inviteToken)
      .then((data) => {
        if (!cancelled) setPreview(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load invite");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  async function handleJoin() {
    setJoining(true);
    setError("");

    try {
      const result = await joinInvite(session.token, inviteToken);
      navigate(`/chat/${result.conversation.id}`, { replace: true });
    } catch (err) {
      setError(err.message || "Could not join group");
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>Group invite</h1>

        {loading ? (
          <p className="muted">Loading invite...</p>
        ) : error ? (
          <div className="error-box">{error}</div>
        ) : (
          <>
            <h2>{preview?.conversation?.title || "Untitled Group"}</h2>
            <p className="muted">
              Members: {preview?.conversation?.participantCount || 0}
            </p>

            <div style={{ display: "flex", gap: 12, marginTop: 16 }}>
              <button className="primary-btn" onClick={handleJoin} disabled={joining}>
                {joining ? "Joining..." : "Join group"}
              </button>
              <button className="secondary-btn" onClick={() => navigate("/chat")}>
                Back
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}