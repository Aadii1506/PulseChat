import {
  formatTime,
  getAvatarUrl,
  getConversationTitle,
  getDirectPeer,
  getInitials
} from "../chat-utils";

export default function Sidebar({
  currentUser,
  conversations,
  selectedConversationId,
  searchTerm,
  onSearchTermChange,
  onSelectConversation,
  onOpenNewChat,
  onOpenAppMenu,
  onlineUserIds,
  unreadMap,
  mobileOpen,
  onCloseMobile,
  pinnedIds
}) {
  const sidebar = (
    <aside className="tg-sidebar">
      <div className="tg-sidebar-top">
        <button className="tg-icon-btn" onClick={onOpenAppMenu} title="Menu">
          ☰
        </button>

        <input
          className="tg-search-input"
          value={searchTerm}
          onChange={(e) => onSearchTermChange(e.target.value)}
          placeholder="Search chats"
        />

        <button className="tg-primary-mini" onClick={onOpenNewChat}>
          New
        </button>
      </div>

      <div className="tg-sidebar-account-wrap">
        <div className="tg-sidebar-section-label">YOUR ACCOUNT</div>

        <button className="tg-account-card" onClick={onOpenAppMenu}>
          <div className="tg-account-avatar-wrap">
            {getAvatarUrl(currentUser) ? (
              <img src={getAvatarUrl(currentUser)} alt="" className="tg-account-avatar-image" />
            ) : (
              <div className="tg-account-avatar">
                {getInitials(currentUser.displayName)}
              </div>
            )}

            <span className="tg-account-you-badge">You</span>
          </div>

          <div className="tg-account-meta">
            <div className="tg-account-name">{currentUser.displayName}</div>
            <div className="tg-account-email">{currentUser.email}</div>
            <div className="tg-account-subtext">Open menu for settings, theme, logout</div>
          </div>
        </button>
      </div>

      <div className="tg-chat-list-wrap">
        <div className="tg-sidebar-section-row">
          <div className="tg-sidebar-section-label">CHATS</div>
          <div className="tg-chat-count">{conversations.length}</div>
        </div>

        <div className="tg-chat-list">
          {conversations.length === 0 ? (
            <div className="tg-empty-note">No conversations</div>
          ) : (
            conversations.map((conversation) => {
              const active = conversation.id === selectedConversationId;
              const peer = getDirectPeer(conversation, currentUser);
              const peerOnline = peer ? onlineUserIds.has(peer.id) : false;
              const unreadCount = unreadMap[conversation.id] || 0;
              const pinned = pinnedIds.includes(conversation.id);
              const title = getConversationTitle(conversation, currentUser);
              const avatarUser =
                conversation.type === "DIRECT"
                  ? peer || { displayName: title }
                  : { displayName: title };

              return (
                <button
                  key={conversation.id}
                  className={`tg-chat-item ${active ? "active" : ""}`}
                  onClick={() => {
                    onSelectConversation(conversation.id);
                    onCloseMobile?.();
                  }}
                >
                  <div className="tg-chat-avatar-shell">
                    {getAvatarUrl(avatarUser) ? (
                      <img
                        src={getAvatarUrl(avatarUser)}
                        alt=""
                        className="tg-chat-avatar-image"
                      />
                    ) : (
                      <div className="tg-chat-avatar">{getInitials(title)}</div>
                    )}
                  </div>

                  <div className="tg-chat-main">
                    <div className="tg-chat-row">
                      <div className="tg-chat-title">
                        <span className="tg-chat-title-text">{title}</span>

                        {conversation.type === "DIRECT" && peer && (
                          <span
                            className={`tg-status-dot ${peerOnline ? "online" : ""}`}
                            title={peerOnline ? "Online" : "Offline"}
                          />
                        )}

                        {conversation.type === "GROUP" && (
                          <span className="tg-chat-type-pill">Group</span>
                        )}

                        {pinned && <span className="tg-pin-mark">📌</span>}
                      </div>

                      <div className="tg-chat-time">
                        {formatTime(
                          conversation.lastMessage?.createdAt || conversation.updatedAt
                        )}
                      </div>
                    </div>

                    <div className="tg-chat-row">
                      <div className="tg-chat-preview">
                        {conversation.lastMessage
                          ? conversation.lastMessage.deletedForEveryone
                            ? "This message was deleted"
                            : conversation.lastMessage.body
                          : "No messages yet"}
                      </div>

                      {unreadCount > 0 && (
                        <div className="tg-unread-badge">
                          {unreadCount > 99 ? "99+" : unreadCount}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="tg-sidebar-desktop">{sidebar}</div>

      <div className={`tg-sidebar-mobile-shell ${mobileOpen ? "open" : ""}`}>
        <div className="tg-sidebar-mobile-overlay" onClick={onCloseMobile} />
        {sidebar}
      </div>
    </>
  );
}