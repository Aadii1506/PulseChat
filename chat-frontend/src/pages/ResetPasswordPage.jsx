import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { resetPassword, validateResetToken } from "../api";

export default function ResetPasswordPage() {
  const { token } = useParams();
  const navigate = useNavigate();

  const [checking, setChecking] = useState(true);
  const [valid, setValid] = useState(false);
  const [form, setForm] = useState({
    newPassword: "",
    confirmPassword: ""
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    let cancelled = false;

    validateResetToken(token)
      .then(() => {
        if (!cancelled) setValid(true);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Invalid or expired reset token");
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setInfo("");

    if (form.newPassword.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }

    if (form.newPassword !== form.confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);

    try {
      const result = await resetPassword(token, form.newPassword);
      setInfo(result.message || "Password reset successful");
      setTimeout(() => {
        navigate("/auth", { replace: true });
      }, 1200);
    } catch (err) {
      setError(err.message || "Could not reset password");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>Reset password</h1>
        <p className="muted">Enter your new password</p>

        {checking ? (
          <p className="muted">Checking reset link...</p>
        ) : !valid ? (
          <>
            {error && <div className="error-box">{error}</div>}
            <button className="secondary-btn" onClick={() => navigate("/auth")}>
              Back to login
            </button>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <label>
              New password
              <input
                type="password"
                value={form.newPassword}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, newPassword: e.target.value }))
                }
                placeholder="New password"
                required
              />
            </label>

            <label>
              Confirm password
              <input
                type="password"
                value={form.confirmPassword}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, confirmPassword: e.target.value }))
                }
                placeholder="Confirm password"
                required
              />
            </label>

            {error && <div className="error-box">{error}</div>}

            {info && (
              <div
                className="error-box"
                style={{
                  borderColor: "rgba(34,197,94,.25)",
                  background: "rgba(34,197,94,.12)",
                  color: "#86efac"
                }}
              >
                {info}
              </div>
            )}

            <button className="primary-btn" disabled={loading} type="submit">
              {loading ? "Resetting..." : "Reset password"}
            </button>

            <button
              type="button"
              className="secondary-btn"
              onClick={() => navigate("/auth")}
            >
              Back to login
            </button>
          </form>
        )}
      </div>
    </div>
  );
}