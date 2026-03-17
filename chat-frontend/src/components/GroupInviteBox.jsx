import { useEffect, useState } from "react";
import { formatDateTime } from "../chat-utils";

export default function GroupInviteBox({
  conversation,
  canManage,
  onCreateInviteLink,
  onLoadInvites,
  onRevokeInvite
}) {
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!conversation || conversation.type !== "GROUP" || !canManage) {
      setInvites([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError("");

    onLoadInvites()
      .then((data) => {
        if (!cancelled) setInvites(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load invites");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [conversation?.id, canManage, onLoadInvites]);

  if (!conversation || conversation.type !== "GROUP" || !canManage) {
    return null;
  }

  async function handleCreate() {
    setCreating(true);
    setError("");

    try {
      const result = await onCreateInviteLink();
      setInvites((prev) => [result, ...prev]);
    } catch (err) {
      setError(err.message || "Could not create invite link");
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(inviteId) {
    const ok = window.confirm("Revoke this invite link?");
    if (!ok) return;

    setRevokingId(inviteId);
    setError("");

    try {
      await onRevokeInvite(inviteId);
      setInvites((prev) => prev.filter((invite) => invite.id !== inviteId));
    } catch (err) {
      setError(err.message || "Could not revoke invite");
    } finally {
      setRevokingId("");
    }
  }

  async function handleCopy(url) {
    try {
      await navigator.clipboard.writeText(url);
      alert("Invite link copied");
    } catch {
      alert("Could not copy invite link");
    }
  }

  return (
    <div className="invite-box">
      <div className="invite-box-header">
        <div>
          <div className="invite-box-title">Invite links</div>
          <div className="invite-box-subtitle">
            Create, share, and revoke join links
          </div>
        </div>

        <button className="secondary-btn" onClick={handleCreate} disabled={creating}>
          {creating ? "Creating..." : "Create link"}
        </button>
      </div>

      {loading ? (
        <div className="muted small-text">Loading invites...</div>
      ) : invites.length === 0 ? (
        <div className="empty-state small">No active invite links</div>
      ) : (
        <div className="invite-list">
          {invites.map((invite) => (
            <div className="invite-item" key={invite.id}>
              <div className="invite-item-url">{invite.inviteUrl}</div>
              <div className="invite-item-meta">
                Expires: {formatDateTime(invite.expiresAt)}
              </div>

              <div className="invite-item-actions">
                <button
                  className="secondary-btn mini-btn"
                  onClick={() => handleCopy(invite.inviteUrl)}
                >
                  Copy
                </button>

                <button
                  className="ghost-btn mini-btn"
                  onClick={() => handleRevoke(invite.id)}
                  disabled={revokingId === invite.id}
                >
                  {revokingId === invite.id ? "Revoking..." : "Revoke"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <div className="error-box small">{error}</div>}
    </div>
  );
}