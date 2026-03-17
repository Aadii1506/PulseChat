import { useEffect, useMemo, useState } from "react";
import { searchUsers } from "../api";

export default function CreateGroupForm({ token, onCreateGroup }) {
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const q = query.trim();

    if (!q) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const users = await searchUsers(token, q);
        setResults(users);
        setError("");
      } catch (err) {
        setResults([]);
        setError(err.message || "Could not search users");
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [query, token]);

  const availableResults = useMemo(() => {
    const selectedIds = new Set(selectedUsers.map((u) => u.id));
    return results.filter((u) => !selectedIds.has(u.id));
  }, [results, selectedUsers]);

  function addUser(user) {
    setSelectedUsers((prev) =>
      prev.some((u) => u.id === user.id) ? prev : [...prev, user]
    );
    setQuery("");
    setResults([]);
  }

  function removeUser(userId) {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== userId));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      if (!title.trim()) {
        throw new Error("Group title is required");
      }

      if (selectedUsers.length < 1) {
        throw new Error("Select at least 1 member");
      }

      await onCreateGroup({
        type: "GROUP",
        title: title.trim(),
        participantIds: selectedUsers.map((u) => u.id)
      });

      setTitle("");
      setQuery("");
      setResults([]);
      setSelectedUsers([]);
    } catch (err) {
      setError(err.message || "Could not create group");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="panel create-group-form" onSubmit={handleSubmit}>
      <div className="section-title">Create group</div>

      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Group title"
        required
      />

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search members by name or email"
      />

      {searching && <div className="muted small-text">Searching...</div>}

      {availableResults.length > 0 && (
        <div className="search-results">
          {availableResults.map((user) => (
            <div className="search-result" key={user.id}>
              <div className="search-user-meta">
                <div className="search-user-name">{user.displayName}</div>
                <div className="search-user-email">{user.email}</div>
              </div>

              <button
                type="button"
                className="secondary-btn mini-btn"
                onClick={() => addUser(user)}
              >
                Add
              </button>
            </div>
          ))}
        </div>
      )}

      {selectedUsers.length > 0 && (
        <div className="selected-user-list">
          {selectedUsers.map((user) => (
            <div className="selected-user-chip" key={user.id}>
              <span>{user.displayName}</span>
              <button
                type="button"
                className="selected-user-remove"
                onClick={() => removeUser(user.id)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {error && <div className="error-box small">{error}</div>}

      <button className="secondary-btn full" disabled={submitting} type="submit">
        {submitting ? "Creating..." : "Create group"}
      </button>
    </form>
  );
}