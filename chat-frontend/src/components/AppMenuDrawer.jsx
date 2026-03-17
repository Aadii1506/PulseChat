import { getAvatarUrl, getInitials } from "../chat-utils";

export default function AppMenuDrawer({
  open,
  currentUser,
  theme,
  onClose,
  onOpenSettings,
  onOpenNewChat,
  onThemeChange,
  onLogout
}) {
  if (!open) return null;

  const avatar = getAvatarUrl(currentUser);

  return (
    <div className="tg-app-drawer-backdrop" onClick={onClose}>
      <div className="tg-app-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="tg-app-drawer-profile">
          {avatar ? (
            <img src={avatar} alt="" className="tg-avatar-image large" />
          ) : (
            <div className="tg-avatar large">{getInitials(currentUser.displayName)}</div>
          )}

          <div>
            <div className="tg-app-drawer-name">{currentUser.displayName}</div>
            <div className="tg-app-drawer-email">{currentUser.email}</div>
          </div>
        </div>

        <button className="tg-drawer-item" onClick={onOpenNewChat}>
          New chat
        </button>

        <button className="tg-drawer-item" onClick={onOpenSettings}>
          Settings
        </button>

        <div className="tg-drawer-block">
          <div className="tg-drawer-label">Theme</div>
          <div className="tg-tab-row">
            <button
              className={theme === "dark" ? "active" : ""}
              onClick={() => onThemeChange("dark")}
            >
              Dark
            </button>
            <button
              className={theme === "light" ? "active" : ""}
              onClick={() => onThemeChange("light")}
            >
              Light
            </button>
          </div>
        </div>

        <button className="tg-drawer-item danger" onClick={onLogout}>
          Logout
        </button>
      </div>
    </div>
  );
}