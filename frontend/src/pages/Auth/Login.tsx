import PasswordInput from "../../components/platform/PasswordInput";
import AuthLayout, { AuthHeader } from "../../components/brand/AuthLayout";
import { useLanguage as useUiLanguage } from "../../contexts/LanguageContext";
import { tr } from "../../i18n/runtime";
import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import type { DeviceLoginChallenge } from "../../services/authService";
import {
  LogIn,
  Loader2,
  MonitorSmartphone,
  ShieldCheck,
  ArrowLeft,
} from "lucide-react";

export default function Login() {
  useUiLanguage();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [challenge, setChallenge] = useState<DeviceLoginChallenge | null>(null);
  const [confirmationPassword, setConfirmationPassword] = useState("");
  const navigate = useNavigate();

  const {
    login,
    confirmDeviceLogin,
    cancelDeviceLogin,
  } = useAuth();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const result = await login(identifier.trim(), password, rememberMe);

      if ("requires_device_confirmation" in result) {
        setChallenge(result);
        setConfirmationPassword("");
      } else {
        navigate("/");
      }
    } catch (err: any) {
      const errorMsg =
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        tr("Unable to sign in. Check your email or username and password.");
      setError(errorMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeviceConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;

    setError("");
    setIsLoading(true);

    try {
      await confirmDeviceLogin(
        challenge.challenge_token,
        confirmationPassword,
        rememberMe,
      );
      navigate("/");
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
        tr("Device confirmation failed. Sign in again."),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeviceCancel = async () => {
    if (!challenge) return;

    setError("");
    setIsLoading(true);

    try {
      await cancelDeviceLogin(challenge.challenge_token);
      setChallenge(null);
      setConfirmationPassword("");
      setPassword("");
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
        tr("Unable to cancel this sign-in request. Try again."),
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeader
        title={tr("Sign in")}
        description={tr("Welcome back! Enter your details to continue.")}
      />

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-500 p-3 rounded-xl mb-6 text-sm text-center">
          {tr(error)}
        </div>
      )}

      {challenge ? (
        <section className="space-y-5">
          <div className="rounded-2xl border border-[var(--brand-highlight)]/40 bg-[var(--brand-highlight)]/5 p-5 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--brand-highlight)]/15">
              <MonitorSmartphone
                size={28}
                className="text-[var(--brand-primary)]"
              />
            </div>

            <h2 className="text-lg font-semibold auth-label">
              {tr("Your account is active on another device")}
            </h2>
            <p className="mt-2 text-sm auth-muted">
              {tr("Choose whether to move your account to this device or keep the other device signed in.")}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-color,var(--brand-highlight))]/30 p-4 space-y-3">
            <div className="flex items-center gap-3">
              <MonitorSmartphone size={20} className="auth-link shrink-0" />
              <div>
                <p className="text-xs auth-muted">{tr("Device")}</p>
                <p className="text-sm font-medium auth-label">
                  {challenge.device.device_name || tr("Unknown device")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <ShieldCheck size={20} className="auth-link shrink-0" />
              <div>
                <p className="text-xs auth-muted">{tr("Browser")}</p>
                <p className="text-sm font-medium auth-label">
                  {challenge.device.browser || tr("Unknown")}
                </p>
              </div>
            </div>

            {challenge.device.last_seen_at && (
              <div className="text-xs auth-muted">
                {tr("Last activity")}:{" "}
                {new Date(challenge.device.last_seen_at).toLocaleString()}
              </div>
            )}
          </div>

          <form onSubmit={handleDeviceConfirm} className="space-y-4">
            <div>
              <label
                htmlFor="device-confirm-password"
                className="block auth-label text-sm font-medium mb-2"
              >
                {tr("Enter your password to continue here")}
              </label>
              <PasswordInput
                id="device-confirm-password"
                name="device-confirm-password"
                autoComplete="current-password"
                value={confirmationPassword}
                onChange={(e) => setConfirmationPassword(e.target.value)}
                required
                className="auth-input"
                placeholder={tr("Password")}
              />
            </div>

            <button
              type="submit"
              disabled={isLoading || !confirmationPassword}
              className="auth-primary"
            >
              {isLoading ? (
                <Loader2 className="animate-spin me-2" size={20} />
              ) : (
                <LogIn className="me-2" size={20} />
              )}
              {tr("Sign out the other device and continue here")}
            </button>
          </form>

          <button
            type="button"
            disabled={isLoading}
            onClick={handleDeviceCancel}
            className="w-full rounded-xl border border-[var(--brand-highlight)]/40 px-4 py-3 text-sm font-medium auth-label hover:bg-[var(--brand-highlight)]/10 disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="inline animate-spin me-2" size={18} />
            ) : (
              <ArrowLeft className="inline me-2" size={18} />
            )}
            {tr("Keep the other device signed in")}
          </button>
        </section>
      ) : (
        <>
          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label
                htmlFor="login-identifier"
                className="block auth-label text-sm font-medium mb-2"
              >
                {tr("Email or username")}
              </label>
              <input
                id="login-identifier"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                className="auth-input"
                placeholder="name@example.com"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block auth-label text-sm font-medium mb-2"
              >
                {tr("Password")}
              </label>
              <PasswordInput
                id="login-password"
                name="password"
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="auth-input"
                placeholder={tr("\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022")}
              />
            </div>

            <div className="flex items-center justify-between text-sm">
              <label className="flex items-center auth-label cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded bg-[var(--brand-nav)] border-gray-700 text-[var(--brand-on-dark)] focus:ring-0 me-2"
                />
                {tr("Remember me")}
              </label>
              <Link to="/forgot-password" className="auth-link hover:underline">
                {tr("Forgot password?")}
              </Link>
            </div>

            <button type="submit" disabled={isLoading} className="auth-primary">
              {isLoading ? (
                <>
                  <Loader2 className="animate-spin me-2" size={20} />
                  {tr("Signing in…")}
                </>
              ) : (
                <>
                  <LogIn className="me-2" size={20} />
                  {tr("Sign in")}
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm auth-muted">
            {tr("Don't have an account?")}{" "}
            <Link to="/register" className="font-medium auth-link hover:underline">
              {tr("Create an account")}
            </Link>
          </p>
        </>
      )}
    </AuthLayout>
  );
}
