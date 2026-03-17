const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
export const WS_URL =
  import.meta.env.VITE_WS_URL || `${API_URL.replace(/^http/, "ws")}/ws`;

async function request(path, options = {}, token) {
  const isFormData = options.body instanceof FormData;

  const headers = {
    ...(!isFormData && options.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers
  });

  const contentType = res.headers.get("content-type") || "";
  let payload = null;

  if (contentType.includes("application/json")) {
    payload = await res.json();
  } else {
    payload = await res.text();
  }

  if (!res.ok) {
    throw new Error(
      payload?.detail ||
        payload?.message ||
        `Request failed with status ${res.status}`
    );
  }

  return payload;
}

export function absoluteMediaUrl(path) {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${API_URL}${path}`;
}

export function register(data) {
  return request("/auth/register", {
    method: "POST",
    body: JSON.stringify(data)
  });
}

export function login(data) {
  return request("/auth/login", {
    method: "POST",
    body: JSON.stringify(data)
  });
}

export function forgotPassword(email) {
  return request("/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email })
  });
}

export function validateResetToken(token) {
  return request(`/auth/reset-password/${token}/validate`);
}

export function resetPassword(token, newPassword) {
  return request("/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, newPassword })
  });
}

export function getMe(token) {
  return request("/me", {}, token);
}

export function updateMe(token, data) {
  return request(
    "/me",
    {
      method: "PATCH",
      body: JSON.stringify(data)
    },
    token
  );
}

export function uploadAvatar(token, file) {
  const body = new FormData();
  body.append("file", file);

  return request(
    "/me/avatar",
    {
      method: "POST",
      body
    },
    token
  );
}

export function getConversations(token) {
  return request("/conversations", {}, token);
}

export function createConversation(token, data) {
  return request(
    "/conversations",
    {
      method: "POST",
      body: JSON.stringify(data)
    },
    token
  );
}

export function getMessages(token, conversationId, limit = 50, before = null) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set("before", before);

  return request(
    `/conversations/${conversationId}/messages?${params.toString()}`,
    {},
    token
  );
}

export function markConversationRead(token, conversationId) {
  return request(
    `/conversations/${conversationId}/read`,
    { method: "POST" },
    token
  );
}

export function searchUsers(token, query) {
  const params = new URLSearchParams({ query });
  return request(`/users/search?${params.toString()}`, {}, token);
}

export function getPresence(token, userIds) {
  if (!userIds.length) {
    return Promise.resolve({ onlineUserIds: [] });
  }

  const params = new URLSearchParams();
  for (const id of userIds) {
    params.append("userIds", id);
  }

  return request(`/users/presence?${params.toString()}`, {}, token);
}

export function addGroupMembers(token, conversationId, userIds) {
  return request(
    `/conversations/${conversationId}/members`,
    {
      method: "POST",
      body: JSON.stringify({ userIds })
    },
    token
  );
}

export function removeGroupMember(token, conversationId, userId) {
  return request(
    `/conversations/${conversationId}/members/${userId}`,
    { method: "DELETE" },
    token
  );
}

export function updateGroupMemberRole(token, conversationId, userId, role) {
  return request(
    `/conversations/${conversationId}/members/${userId}/role`,
    {
      method: "PATCH",
      body: JSON.stringify({ role })
    },
    token
  );
}

export function createInvite(token, conversationId, data = { expiresInHours: 168 }) {
  return request(
    `/conversations/${conversationId}/invites`,
    {
      method: "POST",
      body: JSON.stringify(data)
    },
    token
  );
}

export function listInvites(token, conversationId) {
  return request(`/conversations/${conversationId}/invites`, {}, token);
}

export function revokeInvite(token, inviteId) {
  return request(
    `/invites/${inviteId}/revoke`,
    { method: "POST" },
    token
  );
}

export function previewInvite(inviteToken) {
  return request(`/invites/${inviteToken}`);
}

export function joinInvite(token, inviteToken) {
  return request(
    `/invites/${inviteToken}/join`,
    { method: "POST" },
    token
  );
}

export function updateMessage(token, messageId, body) {
  return request(
    `/messages/${messageId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ body })
    },
    token
  );
}

export function deleteMessage(token, messageId) {
  return request(
    `/messages/${messageId}`,
    { method: "DELETE" },
    token
  );
}