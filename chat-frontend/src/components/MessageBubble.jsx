import { useEffect, useRef, useState } from "react";
import {
  canDeleteMessage,
  canEditMessage,
  displayMessageBody,
  formatTime
} from "../chat-utils";

export default function MessageBubble({
  message,
  conversation,
  currentUser,
  mine,
  showSender,
  isMenuOpen,
  onToggleMenu,
  onCloseMenu,
  onReplyMessage,
  onEditMessage,
  onDeleteMessage
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body || "");
  const shellRef = useRef(null);

  const editable = canEditMessage(message, currentUser.id);
  const deletable = canDeleteMessage(message, conversation, currentUser.id);

  useEffect(() => {
    if (!isMenuOpen) return;

    function handleClickOutside(e) {
      if (shellRef.current && !shellRef.current.contains(e.target)) {
        onCloseMenu();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isMenuOpen, onCloseMenu]);

  async function handleSave() {
    const body = draft.trim();
    if (!body) return;

    await onEditMessage(message.id, body);
    setEditing(false);
    onCloseMenu();
  }

  async function handleDelete() {
    const ok = window.confirm("Delete this message for everyone?");
    if (!ok) return;

    await onDeleteMessage(message.id);
    onCloseMenu();
  }

  function handleReply() {
    onReplyMessage(message);
    onCloseMenu();
  }

  return (
    <div className={`tg-message-row ${mine ? "mine" : "theirs"}`}>
      <div
        ref={shellRef}
        className={`tg-message-shell ${mine ? "mine" : "theirs"}`}
      >
        <div
          className={`tg-message-bubble ${mine ? "mine" : "theirs"} ${
            message.deletedForEveryone ? "deleted" : ""
          }`}
        >
          {showSender && !mine && (
            <div className="tg-message-sender">
              {message.sender?.displayName || "Unknown"}
            </div>
          )}

          {message.replyTo && !editing && (
            <div className="tg-reply-quote">
              <div className="tg-reply-quote-name">
                {message.replyTo.sender?.displayName || "Unknown"}
              </div>
              <div className="tg-reply-quote-body">
                {message.replyTo.deletedForEveryone
                  ? "This message was deleted"
                  : message.replyTo.body}
              </div>
            </div>
          )}

          {!editing ? (
            <>
              <div className="tg-message-body">{displayMessageBody(message)}</div>

              <div className="tg-message-meta">
                <span>{formatTime(message.createdAt)}</span>
                {message.editedAt && !message.deletedForEveryone && <span>edited</span>}
                {mine && message.isPending && <span>sending...</span>}
              </div>

              {!message.isPending && (
                <button
                  className="tg-message-menu-btn"
                  onClick={onToggleMenu}
                  type="button"
                  aria-label="Message actions"
                >
                  ⋮
                </button>
              )}
            </>
          ) : (
            <div className="tg-edit-box">
              <textarea
                className="tg-input"
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="tg-edit-actions">
                <button
                  className="tg-secondary-btn"
                  type="button"
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
                <button
                  className="tg-primary-btn"
                  type="button"
                  onClick={handleSave}
                >
                  Save
                </button>
              </div>
            </div>
          )}
        </div>

        {isMenuOpen && !editing && !message.isPending && (
          <div className={`tg-message-menu-pop ${mine ? "mine" : "theirs"}`}>
            <button type="button" onClick={handleReply}>
              Reply
            </button>

            {editable && (
              <button
                type="button"
                onClick={() => {
                  setEditing(true);
                  onCloseMenu();
                }}
              >
                Edit
              </button>
            )}

            {deletable && (
              <button type="button" className="danger" onClick={handleDelete}>
                Delete
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}