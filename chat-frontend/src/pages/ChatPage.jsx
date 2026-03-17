import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  WS_URL,
  addGroupMembers,
  createConversation,
  createInvite,
  deleteMessage,
  getConversations,
  getMessages,
  getPresence,
  listInvites,
  markConversationRead,
  removeGroupMember,
  revokeInvite,
  updateGroupMemberRole,
  updateMe,
  updateMessage,
  uploadAvatar
} from "../api";
import {
  applyIncomingMessageToConversations,
  applyUpdatedMessageToConversations,
  extractPeerIds,
  getConversationTitle,
  getUnreadCount,
  mergeMessages,
  sortConversations,
  upsertConversation
} from "../chat-utils";
import { loadPinnedChats, loadTheme, savePinnedChats, saveTheme } from "../storage";
import AppMenuDrawer from "../components/AppMenuDrawer";
import Sidebar from "../components/Sidebar";
import NewChatModal from "../components/NewChatModal";
import SettingsModal from "../components/SettingsModal";
import ChatWindow from "../components/ChatWindow";
import RightInfoPanel from "../components/RightInfoPanel";

export default function ChatPage({ session, onLogout, onSessionUpdate }) {
  const navigate = useNavigate();
  const { conversationId } = useParams();

  const token = session.token;
  const currentUser = session.user;

  const [conversations, setConversations] = useState([]);
  const [messagesByConversation, setMessagesByConversation] = useState({});
  const [typingByConversation, setTypingByConversation] = useState({});
  const [onlineUserIds, setOnlineUserIds] = useState(new Set());
  const [socketConnected, setSocketConnected] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [globalError, setGlobalError] = useState("");

  const [sidebarSearch, setSidebarSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [theme, setTheme] = useState(loadTheme());
  const [pinnedChatIds, setPinnedChatIds] = useState(
    loadPinnedChats(session.user.id)
  );

  const socketRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const loadedMessagesRef = useRef(new Set());
  const selectedConversationIdRef = useRef(conversationId || null);

  useEffect(() => {
    selectedConversationIdRef.current = conversationId || null;
  }, [conversationId]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    savePinnedChats(currentUser.id, pinnedChatIds);
  }, [currentUser.id, pinnedChatIds]);

  useEffect(() => {
    setPinnedChatIds(loadPinnedChats(currentUser.id));
  }, [currentUser.id]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === conversationId) || null,
    [conversations, conversationId]
  );

  const selectedMessages = conversationId
    ? messagesByConversation[conversationId] || []
    : [];

  const unreadMap = useMemo(() => {
    const map = {};
    for (const conversation of conversations) {
      map[conversation.id] = getUnreadCount(
        conversation,
        currentUser,
        messagesByConversation[conversation.id]
      );
    }
    return map;
  }, [conversations, messagesByConversation, currentUser]);

  const orderedConversations = useMemo(
    () => sortConversations(conversations, pinnedChatIds),
    [conversations, pinnedChatIds]
  );

  const visibleConversations = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return orderedConversations;

    return orderedConversations.filter((conversation) => {
      const title = getConversationTitle(conversation, currentUser).toLowerCase();
      const preview = (conversation.lastMessage?.body || "").toLowerCase();
      return title.includes(q) || preview.includes(q);
    });
  }, [orderedConversations, sidebarSearch, currentUser]);

  const peerIds = useMemo(
    () => extractPeerIds(conversations, currentUser.id),
    [conversations, currentUser.id]
  );

  const peerIdsKey = useMemo(() => [...peerIds].sort().join("|"), [peerIds]);

  const sendSocketEvent = useCallback((event, data) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ event, data }));
    return true;
  }, []);

  const safeMarkRead = useCallback(
    async (id) => {
      if (!token || !id) return;
      try {
        await markConversationRead(token, id);
      } catch {}
    },
    [token]
  );

  useEffect(() => {
    if (!token) return;
    if (!peerIds.length) {
      setOnlineUserIds(new Set());
      return;
    }

    let cancelled = false;

    getPresence(token, peerIds)
      .then((data) => {
        if (!cancelled) setOnlineUserIds(new Set(data.onlineUserIds || []));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [token, peerIdsKey, peerIds]);

  const handleSocketPacket = useCallback(
    async (packet) => {
      const { event, data } = packet || {};

      if (event === "connected") {
        setSocketConnected(true);
        return;
      }

      if (event === "conversation:new") {
        setConversations((prev) => upsertConversation(prev, data));
        if (!selectedConversationIdRef.current) {
          navigate(`/chat/${data.id}`, { replace: true });
        }
        return;
      }

      if (event === "conversation:updated") {
        setConversations((prev) => upsertConversation(prev, data));
        return;
      }

      if (event === "conversation:removed") {
        setConversations((prev) =>
          prev.filter((conversation) => conversation.id !== data.conversationId)
        );

        setMessagesByConversation((prev) => {
          const next = { ...prev };
          delete next[data.conversationId];
          return next;
        });

        if (selectedConversationIdRef.current === data.conversationId) {
          navigate("/chat", { replace: true });
        }
        return;
      }

      if (event === "message:new") {
        setMessagesByConversation((prev) => ({
          ...prev,
          [data.conversationId]: mergeMessages(prev[data.conversationId] || [], data)
        }));

        setConversations((prev) =>
          applyIncomingMessageToConversations(prev, data)
        );

        setTypingByConversation((prev) => {
          const ids = new Set(prev[data.conversationId] || []);
          ids.delete(data.senderId);
          return { ...prev, [data.conversationId]: [...ids] };
        });

        if (
          selectedConversationIdRef.current === data.conversationId &&
          data.senderId !== currentUser.id
        ) {
          safeMarkRead(data.conversationId);
        }

        return;
      }

      if (event === "message:updated") {
        setMessagesByConversation((prev) => ({
          ...prev,
          [data.conversationId]: mergeMessages(prev[data.conversationId] || [], data)
        }));

        setConversations((prev) =>
          applyUpdatedMessageToConversations(prev, data)
        );
        return;
      }

      if (event === "typing:start") {
        setTypingByConversation((prev) => {
          const ids = new Set(prev[data.conversationId] || []);
          ids.add(data.userId);
          return { ...prev, [data.conversationId]: [...ids] };
        });
        return;
      }

      if (event === "typing:stop") {
        setTypingByConversation((prev) => {
          const ids = new Set(prev[data.conversationId] || []);
          ids.delete(data.userId);
          return { ...prev, [data.conversationId]: [...ids] };
        });
        return;
      }

      if (event === "conversation:read") {
        setConversations((prev) =>
          prev.map((conversation) => {
            if (conversation.id !== data.conversationId) return conversation;

            return {
              ...conversation,
              participants: (conversation.participants || []).map((p) =>
                p.userId === data.userId ? { ...p, lastReadAt: data.readAt } : p
              )
            };
          })
        );
        return;
      }

      if (event === "user:online") {
        setOnlineUserIds((prev) => {
          const next = new Set(prev);
          next.add(data.userId);
          return next;
        });
        return;
      }

      if (event === "user:offline") {
        setOnlineUserIds((prev) => {
          const next = new Set(prev);
          next.delete(data.userId);
          return next;
        });
      }
    },
    [currentUser.id, navigate, safeMarkRead]
  );

  useEffect(() => {
    if (!token) return;

    let active = true;

    function connect() {
      const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
      socketRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        setSocketConnected(true);
      };

      ws.onmessage = async (event) => {
        try {
          const packet = JSON.parse(event.data);
          await handleSocketPacket(packet);
        } catch (err) {
          console.error("Invalid socket message", err);
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setSocketConnected(false);
        reconnectTimerRef.current = setTimeout(connect, 2000);
      };

      ws.onerror = () => ws.close();
    }

    connect();

    return () => {
      active = false;
      clearTimeout(reconnectTimerRef.current);
      setSocketConnected(false);

      const ws = socketRef.current;
      socketRef.current = null;

      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [token, handleSocketPacket]);

  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    setGlobalError("");

    getConversations(token)
      .then((data) => {
        if (cancelled) return;
        setConversations(data);

        if (!conversationId && data[0]?.id) {
          navigate(`/chat/${data[0].id}`, { replace: true });
        } else if (conversationId && !data.some((c) => c.id === conversationId)) {
          navigate(data[0]?.id ? `/chat/${data[0].id}` : "/chat", { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) setGlobalError(err.message || "Could not load conversations");
      });

    return () => {
      cancelled = true;
    };
  }, [token, navigate, conversationId]);

  useEffect(() => {
    if (!token || !conversationId) return;

    sendSocketEvent("conversation:join", { conversationId });
    safeMarkRead(conversationId);

    if (loadedMessagesRef.current.has(conversationId)) return;

    let cancelled = false;
    setLoadingMessages(true);

    getMessages(token, conversationId, 50)
      .then((data) => {
        if (cancelled) return;

        setMessagesByConversation((prev) => ({
          ...prev,
          [conversationId]: data
        }));

        loadedMessagesRef.current.add(conversationId);
      })
      .catch((err) => {
        if (!cancelled) setGlobalError(err.message || "Could not load messages");
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, conversationId, safeMarkRead, sendSocketEvent]);

  async function handleStartDirectChat(user) {
    const conversation = await createConversation(token, {
      type: "DIRECT",
      participantIds: [user.id]
    });

    setConversations((prev) => upsertConversation(prev, conversation));
    navigate(`/chat/${conversation.id}`);
    setMobileSidebarOpen(false);
  }

  async function handleCreateGroup(payload) {
    const conversation = await createConversation(token, payload);
    setConversations((prev) => upsertConversation(prev, conversation));
    navigate(`/chat/${conversation.id}`);
    setMobileSidebarOpen(false);
  }

  async function handleCreateInviteLink() {
    if (!conversationId) throw new Error("No conversation selected");
    return await createInvite(token, conversationId, { expiresInHours: 24 * 7 });
  }

  async function handleLoadInvites() {
    if (!conversationId) return [];
    return await listInvites(token, conversationId);
  }

  async function handleRevokeInvite(inviteId) {
    return await revokeInvite(token, inviteId);
  }

  async function handleAddGroupMembers(userIds) {
    if (!conversationId) throw new Error("No conversation selected");
    const conversation = await addGroupMembers(token, conversationId, userIds);
    setConversations((prev) => upsertConversation(prev, conversation));
    return conversation;
  }

  async function handleRemoveGroupMember(userId) {
    if (!conversationId) throw new Error("No conversation selected");
    await removeGroupMember(token, conversationId, userId);

    if (userId === currentUser.id) {
      setConversations((prev) =>
        prev.filter((conversation) => conversation.id !== conversationId)
      );

      setMessagesByConversation((prev) => {
        const next = { ...prev };
        delete next[conversationId];
        return next;
      });

      navigate("/chat", { replace: true });
      setRightPanelOpen(false);
    }
  }

  async function handleUpdateGroupMemberRole(userId, role) {
    if (!conversationId) throw new Error("No conversation selected");
    const conversation = await updateGroupMemberRole(token, conversationId, userId, role);
    setConversations((prev) => upsertConversation(prev, conversation));
    return conversation;
  }

  async function handleEditMessage(messageId, body) {
    const updated = await updateMessage(token, messageId, body);

    setMessagesByConversation((prev) => ({
      ...prev,
      [updated.conversationId]: mergeMessages(prev[updated.conversationId] || [], updated)
    }));

    setConversations((prev) =>
      applyUpdatedMessageToConversations(prev, updated)
    );
  }

  async function handleDeleteMessage(messageId) {
    const result = await deleteMessage(token, messageId);
    const updated = result.message;

    setMessagesByConversation((prev) => ({
      ...prev,
      [updated.conversationId]: mergeMessages(prev[updated.conversationId] || [], updated)
    }));

    setConversations((prev) =>
      applyUpdatedMessageToConversations(prev, updated)
    );
  }

  async function handleSendMessage(body, replyTarget) {
    if (!currentUser || !conversationId) return;

    const clientMessageId = window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`;

    const ok = sendSocketEvent("message:send", {
      conversationId,
      body,
      clientMessageId,
      replyToMessageId: replyTarget?.id || null
    });

    if (!ok) {
      throw new Error("WebSocket is not connected");
    }

    const tempMessage = {
      id: `temp:${clientMessageId}`,
      conversationId,
      senderId: currentUser.id,
      body,
      clientMessageId,
      createdAt: new Date().toISOString(),
      editedAt: null,
      deletedForEveryone: false,
      deletedAt: null,
      replyTo: replyTarget
        ? {
            id: replyTarget.id,
            senderId: replyTarget.senderId,
            body: replyTarget.deletedForEveryone ? "This message was deleted" : replyTarget.body,
            deletedForEveryone: !!replyTarget.deletedForEveryone,
            sender: replyTarget.sender
          }
        : null,
      sender: {
        id: currentUser.id,
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl
      },
      isPending: true
    };

    setMessagesByConversation((prev) => ({
      ...prev,
      [conversationId]: mergeMessages(prev[conversationId] || [], tempMessage)
    }));

    setConversations((prev) =>
      applyIncomingMessageToConversations(prev, tempMessage)
    );
  }

  const handleTypingStart = useCallback(() => {
    if (!conversationId) return;
    sendSocketEvent("typing:start", { conversationId });
  }, [conversationId, sendSocketEvent]);

  const handleTypingStop = useCallback(() => {
    if (!conversationId) return;
    sendSocketEvent("typing:stop", { conversationId });
  }, [conversationId, sendSocketEvent]);

  async function handleProfileSave(form, avatarFile) {
    let nextSession = session;

    const displayChanged = form.displayName !== session.user.displayName;
    const emailChanged = form.email !== session.user.email;

    if (displayChanged || emailChanged) {
      nextSession = await updateMe(nextSession.token, form);
      onSessionUpdate(nextSession);
    }

    if (avatarFile) {
      nextSession = await uploadAvatar(nextSession.token, avatarFile);
      onSessionUpdate(nextSession);
    }
  }

  function handleSelectConversation(id) {
    navigate(`/chat/${id}`);
    setMobileSidebarOpen(false);
  }

  function handleLogout() {
    onLogout();
    navigate("/auth", { replace: true });
  }

  function togglePinnedCurrentConversation() {
    if (!conversationId) return;

    setPinnedChatIds((prev) =>
      prev.includes(conversationId)
        ? prev.filter((id) => id !== conversationId)
        : [...prev, conversationId]
    );
  }

  return (
    <>
      <div className={`tg-layout ${rightPanelOpen ? "has-right-panel" : ""}`}>
        <Sidebar
          currentUser={currentUser}
          conversations={visibleConversations}
          selectedConversationId={conversationId || null}
          searchTerm={sidebarSearch}
          onSearchTermChange={setSidebarSearch}
          onSelectConversation={handleSelectConversation}
          onOpenNewChat={() => setNewChatOpen(true)}
          onOpenAppMenu={() => setMenuOpen(true)}
          onlineUserIds={onlineUserIds}
          unreadMap={unreadMap}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          pinnedIds={pinnedChatIds}
        />

        <section className="tg-main">
          {globalError && <div className="tg-top-error">{globalError}</div>}

          <ChatWindow
            currentUser={currentUser}
            conversation={selectedConversation}
            messages={selectedMessages}
            typingUserIds={conversationId ? typingByConversation[conversationId] || [] : []}
            onlineUserIds={onlineUserIds}
            socketConnected={socketConnected}
            loadingMessages={loadingMessages}
            onSendMessage={handleSendMessage}
            onTypingStart={handleTypingStart}
            onTypingStop={handleTypingStop}
            onOpenInfo={() => setRightPanelOpen((v) => !v)}
            onOpenSidebar={() => setMobileSidebarOpen(true)}
            onEditMessage={handleEditMessage}
            onDeleteMessage={handleDeleteMessage}
          />
        </section>

        <RightInfoPanel
          open={rightPanelOpen}
          token={token}
          conversation={selectedConversation}
          currentUser={currentUser}
          onClose={() => setRightPanelOpen(false)}
          onAddGroupMembers={handleAddGroupMembers}
          onRemoveGroupMember={handleRemoveGroupMember}
          onUpdateGroupMemberRole={handleUpdateGroupMemberRole}
          onCreateInviteLink={handleCreateInviteLink}
          onLoadInvites={handleLoadInvites}
          onRevokeInvite={handleRevokeInvite}
          isPinned={pinnedChatIds.includes(conversationId || "")}
          onTogglePinned={togglePinnedCurrentConversation}
        />
      </div>

      <AppMenuDrawer
        open={menuOpen}
        currentUser={currentUser}
        theme={theme}
        onClose={() => setMenuOpen(false)}
        onOpenSettings={() => {
          setMenuOpen(false);
          setSettingsOpen(true);
        }}
        onOpenNewChat={() => {
          setMenuOpen(false);
          setNewChatOpen(true);
        }}
        onThemeChange={setTheme}
        onLogout={handleLogout}
      />

      <NewChatModal
        open={newChatOpen}
        token={token}
        onClose={() => setNewChatOpen(false)}
        onStartDirectChat={handleStartDirectChat}
        onCreateGroup={handleCreateGroup}
      />

      <SettingsModal
        open={settingsOpen}
        session={session}
        theme={theme}
        onThemeChange={setTheme}
        onClose={() => setSettingsOpen(false)}
        onSave={handleProfileSave}
        onLogout={handleLogout}
      />
    </>
  );
}