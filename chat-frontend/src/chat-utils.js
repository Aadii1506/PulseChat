import { absoluteMediaUrl } from "./api";

export function getAvatarUrl(user) {
  return absoluteMediaUrl(user?.avatarUrl || null);
}

export function getInitials(text = "") {
  const trimmed = text.trim();
  return trimmed ? trimmed[0].toUpperCase() : "U";
}

export function getDirectPeer(conversation, currentUser) {
  if (!conversation || !currentUser) return null;

  const participant = conversation.participants?.find(
    (p) => p.userId !== currentUser.id
  );

  return participant?.user || null;
}

export function getSelfParticipant(conversation, currentUserId) {
  return conversation?.participants?.find((p) => p.userId === currentUserId) || null;
}

export function getConversationTitle(conversation, currentUser) {
  if (!conversation) return "Select a conversation";
  if (conversation.type === "GROUP") return conversation.title || "Untitled Group";
  return getDirectPeer(conversation, currentUser)?.displayName || "Direct Chat";
}

export function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString();
}

export function displayMessageBody(message) {
  if (!message) return "";
  return message.deletedForEveryone ? "This message was deleted" : message.body;
}

export function upsertConversation(list, conversation) {
  const next = [...list];
  const index = next.findIndex((c) => c.id === conversation.id);

  if (index >= 0) {
    next[index] = { ...next[index], ...conversation };
  } else {
    next.unshift(conversation);
  }

  return next;
}

export function sortConversations(conversations, pinnedIds = []) {
  const pinned = new Set(pinnedIds);

  return [...conversations].sort((a, b) => {
    const aPinned = pinned.has(a.id) ? 1 : 0;
    const bPinned = pinned.has(b.id) ? 1 : 0;

    if (aPinned !== bPinned) return bPinned - aPinned;

    return (
      new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
  });
}

export function applyIncomingMessageToConversations(list, message) {
  const next = [...list];
  const index = next.findIndex((c) => c.id === message.conversationId);

  if (index === -1) return next;

  next[index] = {
    ...next[index],
    updatedAt: message.createdAt,
    lastMessage: message
  };

  return next;
}

export function applyUpdatedMessageToConversations(list, message) {
  const next = [...list];
  const index = next.findIndex((c) => c.id === message.conversationId);

  if (index === -1) return next;

  if (next[index].lastMessage?.id === message.id) {
    next[index] = {
      ...next[index],
      lastMessage: message
    };
  }

  return next;
}

export function mergeMessages(existing, incoming) {
  const next = [...existing];

  const byId = next.findIndex((m) => m.id === incoming.id);
  if (byId >= 0) {
    next[byId] = { ...next[byId], ...incoming, isPending: false };
  } else if (incoming.clientMessageId) {
    const tempIndex = next.findIndex(
      (m) =>
        m.clientMessageId === incoming.clientMessageId &&
        m.senderId === incoming.senderId
    );

    if (tempIndex >= 0) {
      next[tempIndex] = { ...next[tempIndex], ...incoming, isPending: false };
    } else {
      next.push({ ...incoming, isPending: false });
    }
  } else {
    next.push({ ...incoming, isPending: false });
  }

  const deduped = [];
  const seen = new Set();

  for (const msg of next) {
    const key = msg.id || `${msg.senderId}:${msg.clientMessageId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(msg);
  }

  deduped.sort(
    (a, b) =>
      new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  return deduped;
}

export function getUnreadCount(conversation, currentUser, loadedMessages = null) {
  if (!conversation || !currentUser) return 0;

  const selfParticipant = conversation.participants?.find(
    (p) => p.userId === currentUser.id
  );

  const lastReadAt = selfParticipant?.lastReadAt
    ? new Date(selfParticipant.lastReadAt).getTime()
    : 0;

  if (Array.isArray(loadedMessages) && loadedMessages.length > 0) {
    return loadedMessages.filter((m) => {
      const created = new Date(m.createdAt).getTime();
      return m.senderId !== currentUser.id && created > lastReadAt;
    }).length;
  }

  const lastMessage = conversation.lastMessage;
  if (!lastMessage) return 0;

  const created = new Date(lastMessage.createdAt).getTime();
  if (lastMessage.senderId === currentUser.id) return 0;
  return created > lastReadAt ? 1 : 0;
}

export function extractPeerIds(conversations, currentUserId) {
  const ids = new Set();

  for (const conversation of conversations) {
    for (const participant of conversation.participants || []) {
      if (participant.userId !== currentUserId) {
        ids.add(participant.userId);
      }
    }
  }

  return [...ids];
}

export function canManageGroup(conversation, currentUserId) {
  const me = getSelfParticipant(conversation, currentUserId);
  return !!me && ["OWNER", "ADMIN"].includes(me.role);
}

export function canChangeRoles(conversation, currentUserId) {
  const me = getSelfParticipant(conversation, currentUserId);
  return !!me && me.role === "OWNER";
}

export function canDeleteMessage(message, conversation, currentUserId) {
  if (!message || message.deletedForEveryone) return false;
  if (message.senderId === currentUserId) return true;

  const me = getSelfParticipant(conversation, currentUserId);

  return (
    conversation?.type === "GROUP" &&
    !!me &&
    ["OWNER", "ADMIN"].includes(me.role)
  );
}

export function canEditMessage(message, currentUserId) {
  return !!message && message.senderId === currentUserId && !message.deletedForEveryone;
}

export function searchMessages(messages, query) {
  const q = query.trim().toLowerCase();
  if (!q) return messages;

  return messages.filter((m) => {
    const body = (m.body || "").toLowerCase();
    const sender = (m.sender?.displayName || "").toLowerCase();
    const replyBody = (m.replyTo?.body || "").toLowerCase();
    return body.includes(q) || sender.includes(q) || replyBody.includes(q);
  });
}