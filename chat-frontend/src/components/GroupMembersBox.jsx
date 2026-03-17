import { useEffect, useMemo, useState } from "react";
import { searchUsers } from "../api";
import { canChangeRoles, getSelfParticipant } from "../chat-utils";

export default function GroupMembersBox({
  token,
  conversation,
  currentUser,
  onAddMembers,
  onRemoveMember,
  onUpdateRole
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [addingUserId, setAddingUserId] = useState("");
  const [removingUserId, setRemovingUserId] = useState("");
  const [savingRoleUserId, setSavingRoleUserId] = useState("");
  const [draftRoles, setDraftRoles] = useState({});
  const [error, setError] = useState("");

  const me = getSelfParticipant(conversation, currentUser.id);
  const myRole = me?.role || "MEMBER";
  const roleChangeAllowed = canChangeRoles(conversation, currentUser.id);
  const canAddMembers = ["OWNER", "ADMIN"].includes(myRole);

  const memberIds = useMemo(
    () => new Set((conversation?.participants || []).map((p) => p.userId)),
    [conversation]
  );

  useEffect(() => {
    if (!conversation || conversation.type !== "GROUP" || !canAddMembers) return;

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
  }, [query, token, conversation, memberIds, canAddMembers]);

  if (!conversation || conversation.type !== "GROUP") {
    return null;
  }

  async function handleAdd(user) {
    setAddingUserId(user.id);
    setError("");

    try {
      await onAddMembers([user.id]);
      setQuery("");
      setResults([]);
    } catch (err) {
      setError(err.message || "Could not add member");
    } finally {
      setAddingUserId("");
    }
  }

  async function handleRemove(userId, isSelf) {
    const ok = window.confirm(isSelf ? "Leave this group?" : "Remove this member?");
    if (!ok) return;

    setRemovingUserId(userId);
    setError("");

    try {
      await onRemoveMember(userId);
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
      await onUpdateRole(userId, role);
    } catch (err) {
      setError(err.message || "Could not update role");
    } finally {
      setSavingRoleUserId("");
    }
  }

  function canRemoveParticipant(participant) {
    if (participant.userId === currentUser.id) return true;
    if (myRole === "OWNER") return true;
    if (myRole === "ADMIN" && participant.role === "MEMBER") return true;
    return false;
  }

  return (
    <div className="group-box">
      <div className="group-box-title">Members</div>

      {canAddMembers && (
        <>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Add member by name or email"
          />

          {searching && <div className="muted small-text">Searching...</div>}

          {results.length > 0 && (
            <div className="search-results">
              {results.map((user) => (
                <div className="search-result" key={user.id}>
                  <div className="search-user-meta">
                    <div className="search-user-name">{user.displayName}</div>
                    <div className="search-user-email">{user.email}</div>
                  </div>

                  <button
                    type="button"
                    className="secondary-btn mini-btn"
                    onClick={() => handleAdd(user)}
                    disabled={addingUserId === user.id}
                  >
                    {addingUserId === user.id ? "Adding..." : "Add"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <div className="member-list">
        {(conversation.participants || []).map((participant) => {
          const isSelf = participant.userId === currentUser.id;
          const draftRole = draftRoles[participant.userId] ?? participant.role;

          return (
            <div className="member-row" key={participant.userId}>
              <div className="member-meta">
                <div className="member-name">
                  {participant.user?.displayName || "Unknown"}
                  {isSelf ? " (You)" : ""}
                  <span className={`role-badge role-${participant.role?.toLowerCase()}`}>
                    {participant.role}
                  </span>
                </div>
                <div className="member-email">
                  {participant.user?.email || ""}
                </div>
              </div>

              <div className="member-actions">
                {roleChangeAllowed && !isSelf && (
                  <>
                    <select
                      className="role-select"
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
                      type="button"
                      className="secondary-btn mini-btn"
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
                    type="button"
                    className={isSelf ? "ghost-btn mini-btn" : "secondary-btn mini-btn"}
                    onClick={() => handleRemove(participant.userId, isSelf)}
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

      {error && <div className="error-box small">{error}</div>}
    </div>
  );
}