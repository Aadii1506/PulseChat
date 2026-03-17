const SESSION_KEY = "tg_chat_session_v3";
const THEME_KEY = "tg_chat_theme_v1";
const PINS_PREFIX = "tg_chat_pins_v1:";

export function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

export function loadTheme() {
  return localStorage.getItem(THEME_KEY) || "dark";
}

export function saveTheme(theme) {
  localStorage.setItem(THEME_KEY, theme);
}

export function loadPinnedChats(userId) {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(`${PINS_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePinnedChats(userId, ids) {
  if (!userId) return;
  localStorage.setItem(`${PINS_PREFIX}${userId}`, JSON.stringify(ids));
}