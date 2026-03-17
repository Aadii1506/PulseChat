import { useEffect, useState } from "react";
import { searchUsers } from "../api";

export default function UserSearch({ token, onStartDirectChat }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [startingUserId, setStartingUserId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const q = query.trim();

    if (!q) {
      setResults([]);
      setError("");
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const users = await searchUsers(token, q);
        setResults(users);
        setError("");
      } catch (err) {
        setResults([]);
        setError(err.message || "Could not search users");
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query, token]);

  async function handleStart(user) {
    setStartingUserId(user.id);
    setError("");

    try {
      await onStartDirectChat(user);
      setQuery("");
      setResults([]);
    } catch (err) {
      setError(err.message || "Could not start chat");
    } finally {
      setStartingUserId("");
    }
  }

  return (
    <div className="panel">
      <div className="section-title">Start direct chat</div>

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name or email"
      />

      {loading && <div className="muted small-text">Searching...</div>}
      {error && <div className="error-box small">{error}</div>}

      {query.trim() && !loading && results.length === 0 && !error && (
        <div className="empty-state small">No users found</div>
      )}

      <div className="search-results">
        {results.map((user) => (
          <div className="search-result" key={user.id}>
            <div className="search-user-meta">
              <div className="search-user-name">{user.displayName}</div>
              <div className="search-user-email">{user.email}</div>
            </div>

            <button
              className="secondary-btn mini-btn"
              onClick={() => handleStart(user)}
              disabled={startingUserId === user.id}
            >
              {startingUserId === user.id ? "Opening..." : "Chat"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}