import { useState } from "react";
import { forgotPassword, login, register } from "../api";

export default function AuthPage({
  onAuthSuccess,
  title = "Realtime Chat",
  subtitle = "Telegram-like frontend for your FastAPI backend"
}) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({
    email: "",
    password: "",
    displayName: ""
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [devResetUrl, setDevResetUrl] = useState("");

  function updateField(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
    setInfo("");
    setDevResetUrl("");
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setInfo("");
    setDevResetUrl("");
    setLoading(true);

    try {
      if (mode === "forgot") {
        const result = await forgotPassword(form.email);
        setInfo(result.message || "If the account exists, reset instructions were generated.");
        setDevResetUrl(result.devResetUrl || "");
      } else {
        const payload =
          mode === "login"
            ? { email: form.email, password: form.password }
            : {
                email: form.email,
                password: form.password,
                displayName: form.displayName
              };

        const session =
          mode === "login" ? await login(payload) : await register(payload);

        onAuthSuccess(session);
      }
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>{title}</h1>
        <p className="muted">{subtitle}</p>

        <div className="auth-tabs">
          <button
            className={mode === "login" ? "active" : ""}
            onClick={() => switchMode("login")}
            type="button"
          >
            Login
          </button>
          <button
            className={mode === "register" ? "active" : ""}
            onClick={() => switchMode("register")}
            type="button"
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === "register" && (
            <label>
              Display name
              <input
                name="displayName"
                value={form.displayName}
                onChange={updateField}
                placeholder="Alice"
                required
              />
            </label>
          )}

          <label>
            Email
            <input
              name="email"
              type="email"
              value={form.email}
              onChange={updateField}
              placeholder="alice@example.com"
              required
            />
          </label>

          {mode !== "forgot" && (
            <label>
              Password
              <input
                name="password"
                type="password"
                value={form.password}
                onChange={updateField}
                placeholder="123456"
                required
              />
            </label>
          )}

          {mode === "login" && (
            <button
              type="button"
              className="ghost-btn"
              onClick={() => switchMode("forgot")}
            >
              Forgot password?
            </button>
          )}

          {mode === "forgot" && (
            <button
              type="button"
              className="ghost-btn"
              onClick={() => switchMode("login")}
            >
              Back to login
            </button>
          )}

          {error && <div className="error-box">{error}</div>}

          {info && (
            <div className="error-box" style={{ borderColor: "rgba(34,197,94,.25)", background: "rgba(34,197,94,.12)", color: "#86efac" }}>
              {info}
              {devResetUrl && (
                <div style={{ marginTop: 10, wordBreak: "break-all" }}>
                  <strong>Dev reset link:</strong><br />
                  <a href={devResetUrl} style={{ color: "#93c5fd" }}>
                    {devResetUrl}
                  </a>
                </div>
              )}
            </div>
          )}

          <button className="primary-btn" disabled={loading} type="submit">
            {loading
              ? "Please wait..."
              : mode === "login"
              ? "Login"
              : mode === "register"
              ? "Create account"
              : "Send reset link"}
          </button>
        </form>
      </div>
    </div>
  );
}