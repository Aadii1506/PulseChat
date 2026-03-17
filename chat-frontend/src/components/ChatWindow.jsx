import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatDateTime,
  getConversationTitle,
  getDirectPeer,
  searchMessages
} from "../chat-utils";
import MessageBubble from "./MessageBubble";

export default function ChatWindow({
  currentUser,
  conversation,
  messages,
  typingUserIds,
  onlineUserIds,
  socketConnected,
  loadingMessages,
  onSendMessage,
  onTypingStart,
  onTypingStop,
  onOpenInfo,
  onOpenSidebar,
  onEditMessage,
  onDeleteMessage
}) {
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState("");
  const [replyTarget, setReplyTarget] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const [activeMenuMessageId, setActiveMenuMessageId] = useState(null);

  const bottomRef = useRef(null);
  const stopTypingTimerRef = useRef(null);
  const isTypingRef = useRef(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, conversation?.id]);

  useEffect(() => {
    setReplyTarget(null);
    setMessageSearch("");
    setSearchOpen(false);
    setActiveMenuMessageId(null);
  }, [conversation?.id]);

  useEffect(() => {
    return () => clearTimeout(stopTypingTimerRef.current);
  }, []);

  const directPeer = useMemo(
    () => getDirectPeer(conversation, currentUser),
    [conversation, currentUser]
  );

  const directPeerOnline = directPeer ? onlineUserIds.has(directPeer.id) : false;

  const typingNames = useMemo(() => {
    if (!conversation) return [];
    return (typingUserIds || [])
      .filter((userId) => userId !== currentUser.id)
      .map((userId) => {
        const participant = conversation.participants?.find(
          (p) => p.userId === userId
        );
        return participant?.user?.displayName || "Someone";
      });
  }, [typingUserIds, conversation, currentUser.id]);

  const visibleMessages = useMemo(
    () => searchMessages(messages, messageSearch),
    [messages, messageSearch]
  );

  function stopTypingIfNeeded() {
    if (isTypingRef.current) {
      onTypingStop();
      isTypingRef.current = false;
    }
    clearTimeout(stopTypingTimerRef.current);
  }

  function handleDraftChange(e) {
    const value = e.target.value;
    setDraft(value);

    if (!conversation) return;

    if (value.trim()) {
      if (!isTypingRef.current) {
        onTypingStart();
        isTypingRef.current = true;
      }

      clearTimeout(stopTypingTimerRef.current);
      stopTypingTimerRef.current = setTimeout(() => {
        if (isTypingRef.current) {
          onTypingStop();
          isTypingRef.current = false;
        }
      }, 1000);
    } else {
      stopTypingIfNeeded();
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;

    setSendError("");

    try {
      await onSendMessage(body, replyTarget);
      setDraft("");
      setReplyTarget(null);
      stopTypingIfNeeded();
    } catch (err) {
      setSendError(err.message || "Could not send message");
    }
  }

  if (!conversation) {
    return (
      <main className="tg-chat-window empty">
        <div className="tg-empty-state">
          <h2>Select a chat</h2>
          <p>Your conversations will appear here.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="tg-chat-window">
      <div className="tg-chat-header">
        <div className="tg-chat-header-left">
          <button className="tg-icon-btn tg-mobile-only" onClick={onOpenSidebar}>
            ☰
          </button>

          <div className="tg-chat-header-meta">
            <div className="tg-chat-header-title">
              {getConversationTitle(conversation, currentUser)}
            </div>
            <div className="tg-chat-header-subtitle">
              {conversation.type === "DIRECT" && directPeer
                ? directPeerOnline
                  ? `${directPeer.displayName} online`
                  : `${directPeer.displayName} offline`
                : `${conversation.participants?.length || 0} members`}
            </div>
          </div>
        </div>

        <div className="tg-chat-header-actions">
          <div className={`tg-rt-badge ${socketConnected ? "ok" : "bad"}`}>
            {socketConnected ? "Connected" : "Disconnected"}
          </div>

          <button
            className="tg-icon-btn"
            onClick={() => setSearchOpen((v) => !v)}
            title="Search in chat"
          >
            🔍
          </button>

          <button className="tg-icon-btn" onClick={onOpenInfo} title="Info">
            ℹ
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="tg-chat-search-bar">
          <input
            className="tg-input"
            value={messageSearch}
            onChange={(e) => setMessageSearch(e.target.value)}
            placeholder="Search in this chat"
          />
        </div>
      )}

      <div
        className="tg-messages-area"
        onClick={() => {
          if (activeMenuMessageId) {
            setActiveMenuMessageId(null);
          }
        }}
      >
        {loadingMessages ? (
          <div className="tg-empty-note">Loading messages...</div>
        ) : visibleMessages.length === 0 ? (
          <div className="tg-empty-note">
            {messageSearch ? "No matching messages" : "No messages yet"}
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const mine = msg.senderId === currentUser.id;

            return (
              <MessageBubble
                key={msg.id}
                message={msg}
                conversation={conversation}
                currentUser={currentUser}
                mine={mine}
                showSender={conversation.type === "GROUP"}
                isMenuOpen={activeMenuMessageId === msg.id}
                onToggleMenu={(e) => {
                  e?.stopPropagation?.();
                  setActiveMenuMessageId((prev) => (prev === msg.id ? null : msg.id));
                }}
                onCloseMenu={() => setActiveMenuMessageId(null)}
                onReplyMessage={setReplyTarget}
                onEditMessage={onEditMessage}
                onDeleteMessage={onDeleteMessage}
              />
            );
          })
        )}

        {typingNames.length > 0 && (
          <div className="tg-typing-indicator">
            {typingNames.join(", ")} {typingNames.length > 1 ? "are" : "is"} typing...
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {conversation.type === "DIRECT" && directPeer && (
        <div className="tg-read-info">
          {conversation.participants?.find((p) => p.userId === directPeer.id)?.lastReadAt
            ? `Last read by ${directPeer.displayName}: ${formatDateTime(
                conversation.participants.find((p) => p.userId === directPeer.id)?.lastReadAt
              )}`
            : `${directPeer.displayName} has not read yet`}
        </div>
      )}

      {replyTarget && (
        <div className="tg-reply-bar">
          <div className="tg-reply-bar-content">
            <div className="tg-reply-bar-name">
              Replying to {replyTarget.sender?.displayName || "Unknown"}
            </div>
            <div className="tg-reply-bar-body">
              {replyTarget.deletedForEveryone ? "This message was deleted" : replyTarget.body}
            </div>
          </div>
          <button className="tg-icon-btn" onClick={() => setReplyTarget(null)}>✕</button>
        </div>
      )}

      <form className="tg-composer" onSubmit={handleSubmit}>
        <input
          className="tg-composer-input"
          value={draft}
          onChange={handleDraftChange}
          placeholder={socketConnected ? "Write a message..." : "Waiting for realtime connection..."}
          disabled={!socketConnected}
        />
        <button className="tg-send-btn" type="submit" disabled={!socketConnected}>
          Send
        </button>
      </form>

      {sendError && <div className="tg-error tg-composer-error">{sendError}</div>}
    </main>
  );
}