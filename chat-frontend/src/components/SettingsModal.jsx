import { useEffect, useMemo, useState } from "react";
import { getAvatarUrl, getInitials } from "../chat-utils";

export default function SettingsModal({
  open,
  session,
  theme,
  onThemeChange,
  onClose,
  onSave,
  onLogout
}) {
  const [form, setForm] = useState({
    displayName: "",
    email: ""
  });
  const [avatarFile, setAvatarFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !session?.user) return;
    setForm({
      displayName: session.user.displayName || "",
      email: session.user.email || ""
    });
    setAvatarFile(null);
    setError("");
  }, [open, session]);

  const avatarPreview = useMemo(() => {
    if (avatarFile) return URL.createObjectURL(avatarFile);
    return getAvatarUrl(session?.user);
  }, [avatarFile, session]);

  useEffect(() => {
    return () => {
      if (avatarPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(avatarPreview);
      }
    };
  }, [avatarPreview]);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      await onSave(form, avatarFile);
      onClose();
    } catch (err) {
      setError(err.message || "Could not update profile");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="tg-modal-backdrop" onClick={onClose}>
      <div className="tg-modal tg-settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tg-modal-header">
          <h3>Settings</h3>
          <button className="tg-icon-btn" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit} className="tg-form">
          <div className="tg-settings-avatar-row">
            {avatarPreview ? (
              <img src={avatarPreview} alt="" className="tg-avatar-image settings" />
            ) : (
              <div className="tg-avatar settings">
                {getInitials(form.displayName || session.user.displayName)}
              </div>
            )}

            <div>
              <label className="tg-file-label">
                <span>Upload avatar</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>
          </div>

          <label>
            Display name
            <input
              className="tg-input"
              value={form.displayName}
              onChange={(e) => setForm((p) => ({ ...p, displayName: e.target.value }))}
            />
          </label>

          <label>
            Email
            <input
              className="tg-input"
              type="email"
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
            />
          </label>

          <div>
            <div className="tg-drawer-label">Theme</div>
            <div className="tg-tab-row">
              <button
                type="button"
                className={theme === "dark" ? "active" : ""}
                onClick={() => onThemeChange("dark")}
              >
                Dark
              </button>
              <button
                type="button"
                className={theme === "light" ? "active" : ""}
                onClick={() => onThemeChange("light")}
              >
                Light
              </button>
            </div>
          </div>

          {error && <div className="tg-error">{error}</div>}

          <div className="tg-modal-actions tg-space-between">
            <button type="button" className="tg-danger-btn" onClick={onLogout}>
              Logout
            </button>

            <div className="tg-row-gap">
              <button type="button" className="tg-secondary-btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="tg-primary-btn" disabled={loading}>
                {loading ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}