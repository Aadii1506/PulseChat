import { useEffect, useMemo, useState } from "react";
import { searchUsers } from "../api";
import {
  canChangeRoles,
  canManageGroup,
  formatDateTime,
  getAvatarUrl,
  getConversationTitle,
  getDirectPeer,
  getInitials
} from "../chat-utils";

export default function RightInfoPanel({
  open,
  token,
  conversation,
  currentUser,
  onClose,
  onAddGroupMembers,
  onRemoveGroupMember,
  onUpdateGroupMemberRole,
  onCreateInviteLink,
  onLoadInvites,
  onRevokeInvite,
  isPinned,
  onTogglePinned
}) {
  const [tab, setTab] = useState("about");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [addingUserId, setAddingUserId] = useState("");
  const [removingUserId, setRemovingUserId] = useState("");
  const [savingRoleUserId, setSavingRoleUserId] = useState("");
  const [draftRoles, setDraftRoles] = useState({});
  const [invites, setInvites] = useState([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [revokingInviteId, setRevokingInviteId] = useState("");
  const [error, setError] = useState("");

  const groupManageAllowed = canManageGroup(conversation, currentUser?.id);
  const roleChangeAllowed = canChangeRoles(conversation, currentUser?.id);
  const directPeer = useMemo(
    () => getDirectPeer(conversation, currentUser),
    [conversation, currentUser]
  );

  const memberIds = useMemo(
    () => new Set((conversation?.participants || []).map((p) => p.userId)),
    [conversation]
  );

  useEffect(() => {
    setTab("about");
    setQuery("");
    setResults([]);
    setInvites([]);
    setError("");
  }, [conversation?.id]);

  useEffect(() => {
    if (!open || !conversation || conversation.type !== "GROUP" || !groupManageAllowed) return;

    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      setError("");

      try {
        const users = await searchUsers(token, q);
        setResults(users.filter((u) => !memberIds.has(u.id)));
      } catch (err) {
        setResults([]);
        setError(err.message || "Could not search users");
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [open, query, token, conversation, groupManageAllowed, memberIds]);

  useEffect(() => {
    if (!open || tab !== "invites" || !conversation || conversation.type !== "GROUP" || !groupManageAllowed) {
      return;
    }

    let cancelled = false;
    setLoadingInvites(true);

    onLoadInvites()
      .then((data) => {
        if (!cancelled) setInvites(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load invites");
      })
      .finally(() => {
        if (!cancelled) setLoadingInvites(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, tab, conversation?.id, groupManageAllowed, onLoadInvites]);

  if (!open || !conversation) return null;

  async function handleAdd(user) {
    setAddingUserId(user.id);
    setError("");

    try {
      await onAddGroupMembers([user.id]);
      setQuery("");
      setResults([]);
    } catch (err) {
      setError(err.message || "Could not add member");
    } finally {
      setAddingUserId("");
    }
  }

  async function handleRemove(userId) {
    const isSelf = userId === currentUser.id;
    const ok = window.confirm(isSelf ? "Leave this group?" : "Remove this member?");
    if (!ok) return;

    setRemovingUserId(userId);
    setError("");

    try {
      await onRemoveGroupMember(userId);
    } catch (err) {
      setError(err.message || "Could not remove member");
    } finally {
      setRemovingUserId("");
    }
  }

  async function handleSaveRole(userId) {
    const role = draftRoles[userId];
    if (!role) return;

    setSavingRoleUserId(userId);
    setError("");

    try {
      await onUpdateGroupMemberRole(userId, role);
    } catch (err) {
      setError(err.message || "Could not update role");
    } finally {
      setSavingRoleUserId("");
    }
  }

  async function handleCreateInvite() {
    setCreatingInvite(true);
    setError("");

    try {
      const invite = await onCreateInviteLink();
      setInvites((prev) => [invite, ...prev]);
      setTab("invites");
    } catch (err) {
      setError(err.message || "Could not create invite");
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleRevokeInvite(inviteId) {
    const ok = window.confirm("Revoke this invite?");
    if (!ok) return;

    setRevokingInviteId(inviteId);
    setError("");

    try {
      await onRevokeInvite(inviteId);
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    } catch (err) {
      setError(err.message || "Could not revoke invite");
    } finally {
      setRevokingInviteId("");
    }
  }

  async function copyInvite(url) {
    try {
      await navigator.clipboard.writeText(url);
      alert("Invite copied");
    } catch {
      alert("Could not copy invite");
    }
  }

  function canRemoveParticipant(participant) {
    const me = conversation.participants?.find((p) => p.userId === currentUser.id);
    if (!me) return false;
    if (participant.userId === currentUser.id) return true;
    if (me.role === "OWNER") return true;
    if (me.role === "ADMIN" && participant.role === "MEMBER") return true;
    return false;
  }

  return (
    <aside className={`tg-right-panel ${open ? "open" : ""}`}>
      <div className="tg-right-panel-header">
        <div>
          <div className="tg-right-panel-title">
            {getConversationTitle(conversation, currentUser)}
          </div>
          <div className="tg-right-panel-subtitle">
            {conversation.type === "GROUP"
              ? `${conversation.participants?.length || 0} members`
              : directPeer?.email || ""}
          </div>
        </div>

        <button className="tg-icon-btn" onClick={onClose}>✕</button>
      </div>

      <div className="tg-right-tabs">
        <button className={tab === "about" ? "active" : ""} onClick={() => setTab("about")}>
          About
        </button>

        {conversation.type === "GROUP" && (
          <button className={tab === "members" ? "active" : ""} onClick={() => setTab("members")}>
            Members
          </button>
        )}

        {conversation.type === "GROUP" && groupManageAllowed && (
          <button className={tab === "invites" ? "active" : ""} onClick={() => setTab("invites")}>
            Invites
          </button>
        )}
      </div>

      {tab === "about" && (
        <div className="tg-panel-section">
          {conversation.type === "DIRECT" ? (
            <div className="tg-about-profile">
              {getAvatarUrl(directPeer) ? (
                <img src={getAvatarUrl(directPeer)} alt="" className="tg-avatar-image right" />
              ) : (
                <div className="tg-avatar large">
                  {getInitials(directPeer?.displayName || "U")}
                </div>
              )}
              <div className="tg-about-name">{directPeer?.displayName || "-"}</div>
              <div className="tg-about-sub">{directPeer?.email || "-"}</div>
            </div>
          ) : (
            <>
              <div className="tg-info-row">
                <span>Title</span>
                <strong>{conversation.title || "Untitled Group"}</strong>
              </div>
              <div className="tg-info-row">
                <span>Type</span>
                <strong>{conversation.type}</strong>
              </div>
              <div className="tg-info-row">
                <span>Created</span>
                <strong>{formatDateTime(conversation.createdAt)}</strong>
              </div>
            </>
          )}

          <button className="tg-secondary-btn full" onClick={onTogglePinned}>
            {isPinned ? "Unpin chat" : "Pin chat"}
          </button>
        </div>
      )}

      {tab === "members" && conversation.type === "GROUP" && (
        <div className="tg-panel-section">
          {groupManageAllowed && (
            <>
              <input
                className="tg-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Add member by name or email"
              />

              {searching && <div className="tg-muted">Searching...</div>}

              <div className="tg-search-results">
                {results.map((user) => (
                  <button
                    key={user.id}
                    className="tg-search-item"
                    onClick={() => handleAdd(user)}
                    disabled={addingUserId === user.id}
                  >
                    <div>
                      <div className="tg-search-name">{user.displayName}</div>
                      <div className="tg-search-email">{user.email}</div>
                    </div>
                    <span>{addingUserId === user.id ? "Adding..." : "Add"}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="tg-member-list">
            {(conversation.participants || []).map((participant) => {
              const isSelf = participant.userId === currentUser.id;
              const draftRole = draftRoles[participant.userId] ?? participant.role;

              return (
                <div className="tg-member-item" key={participant.userId}>
                  <div className="tg-member-meta">
                    <div className="tg-member-name">
                      {participant.user?.displayName || "Unknown"}
                      {isSelf ? " (You)" : ""}
                    </div>
                    <div className="tg-member-sub">{participant.user?.email || ""}</div>
                    <div className={`tg-role-pill role-${participant.role?.toLowerCase()}`}>
                      {participant.role}
                    </div>
                  </div>

                  <div className="tg-member-actions">
                    {roleChangeAllowed && !isSelf && (
                      <>
                        <select
                          className="tg-select"
                          value={draftRole}
                          onChange={(e) =>
                            setDraftRoles((prev) => ({
                              ...prev,
                              [participant.userId]: e.target.value
                            }))
                          }
                        >
                          <option value="MEMBER">MEMBER</option>
                          <option value="ADMIN">ADMIN</option>
                          <option value="OWNER">OWNER</option>
                        </select>

                        <button
                          className="tg-secondary-btn"
                          disabled={
                            savingRoleUserId === participant.userId ||
                            draftRole === participant.role
                          }
                          onClick={() => handleSaveRole(participant.userId)}
                        >
                          {savingRoleUserId === participant.userId ? "Saving..." : "Save"}
                        </button>
                      </>
                    )}

                    {canRemoveParticipant(participant) && (
                      <button
                        className="tg-ghost-btn"
                        onClick={() => handleRemove(participant.userId)}
                        disabled={removingUserId === participant.userId}
                      >
                        {removingUserId === participant.userId
                          ? "Working..."
                          : isSelf
                          ? "Leave"
                          : "Remove"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "invites" && conversation.type === "GROUP" && groupManageAllowed && (
        <div className="tg-panel-section">
          <button className="tg-primary-btn full" onClick={handleCreateInvite} disabled={creatingInvite}>
            {creatingInvite ? "Creating..." : "Create invite link"}
          </button>

          {loadingInvites ? (
            <div className="tg-muted">Loading invites...</div>
          ) : invites.length === 0 ? (
            <div className="tg-empty-note">No active invites</div>
          ) : (
            <div className="tg-invite-list">
              {invites.map((invite) => (
                <div key={invite.id} className="tg-invite-item">
                  <div className="tg-invite-url">{invite.inviteUrl}</div>
                  <div className="tg-invite-meta">
                    Expires: {formatDateTime(invite.expiresAt)}
                  </div>

                  <div className="tg-row-gap">
                    <button className="tg-secondary-btn" onClick={() => copyInvite(invite.inviteUrl)}>
                      Copy
                    </button>
                    <button
                      className="tg-ghost-btn"
                      onClick={() => handleRevokeInvite(invite.id)}
                      disabled={revokingInviteId === invite.id}
                    >
                      {revokingInviteId === invite.id ? "Revoking..." : "Revoke"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && <div className="tg-error">{error}</div>}
    </aside>
  );
}