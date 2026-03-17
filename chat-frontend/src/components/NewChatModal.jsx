import { useEffect, useMemo, useState } from "react";
import { searchUsers } from "../api";

export default function NewChatModal({
  open,
  token,
  onClose,
  onStartDirectChat,
  onCreateGroup
}) {
  const [mode, setMode] = useState("DIRECT");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [groupTitle, setGroupTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;

    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const users = await searchUsers(token, q);
        setResults(users);
      } catch (err) {
        setError(err.message || "Could not search users");
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [query, token, open]);

  const selectedIds = useMemo(
    () => new Set(selectedUsers.map((u) => u.id)),
    [selectedUsers]
  );

  useEffect(() => {
    if (!open) {
      setMode("DIRECT");
      setQuery("");
      setResults([]);
      setSelectedUsers([]);
      setGroupTitle("");
      setError("");
      setSubmitting(false);
    }
  }, [open]);

  if (!open) return null;

  function addUser(user) {
    if (mode === "DIRECT") {
      setSelectedUsers([user]);
    } else {
      setSelectedUsers((prev) =>
        prev.some((u) => u.id === user.id) ? prev : [...prev, user]
      );
    }
    setQuery("");
    setResults([]);
  }

  function removeUser(userId) {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== userId));
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError("");

    try {
      if (mode === "DIRECT") {
        if (selectedUsers.length !== 1) throw new Error("Select 1 user");
        await onStartDirectChat(selectedUsers[0]);
      } else {
        if (!groupTitle.trim()) throw new Error("Group title is required");
        if (selectedUsers.length < 1) throw new Error("Select at least 1 member");

        await onCreateGroup({
          type: "GROUP",
          title: groupTitle.trim(),
          participantIds: selectedUsers.map((u) => u.id)
        });
      }

      onClose();
    } catch (err) {
      setError(err.message || "Could not continue");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="tg-modal-backdrop" onClick={onClose}>
      <div className="tg-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tg-modal-header">
          <h3>New Chat</h3>
          <button className="tg-icon-btn" onClick={onClose}>✕</button>
        </div>

        <div className="tg-tab-row">
          <button
            className={mode === "DIRECT" ? "active" : ""}
            onClick={() => {
              setMode("DIRECT");
              setSelectedUsers([]);
            }}
          >
            Direct
          </button>
          <button
            className={mode === "GROUP" ? "active" : ""}
            onClick={() => {
              setMode("GROUP");
              setSelectedUsers([]);
            }}
          >
            Group
          </button>
        </div>

        {mode === "GROUP" && (
          <input
            className="tg-input"
            value={groupTitle}
            onChange={(e) => setGroupTitle(e.target.value)}
            placeholder="Group title"
          />
        )}

        <input
          className="tg-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or email"
        />

        {loading && <div className="tg-muted">Searching...</div>}

        {selectedUsers.length > 0 && (
          <div className="tg-chip-list">
            {selectedUsers.map((user) => (
              <div className="tg-chip" key={user.id}>
                <span>{user.displayName}</span>
                <button onClick={() => removeUser(user.id)}>×</button>
              </div>
            ))}
          </div>
        )}

        <div className="tg-search-results">
          {results
            .filter((u) => !selectedIds.has(u.id))
            .map((user) => (
              <button
                key={user.id}
                className="tg-search-item"
                onClick={() => addUser(user)}
              >
                <div>
                  <div className="tg-search-name">{user.displayName}</div>
                  <div className="tg-search-email">{user.email}</div>
                </div>
                <span>{mode === "DIRECT" ? "Open" : "Add"}</span>
              </button>
            ))}
        </div>

        {error && <div className="tg-error">{error}</div>}

        <div className="tg-modal-actions">
          <button className="tg-secondary-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="tg-primary-btn" onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Please wait..." : mode === "DIRECT" ? "Open chat" : "Create group"}
          </button>
        </div>
      </div>
    </div>
  );
}