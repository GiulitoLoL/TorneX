import { useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router";

import { ApiError } from "../api/client";
import { useAuthSession } from "../auth/auth-session";
import { recaptchaEnabled } from "../auth/recaptcha";
import RecaptchaField, {
  type RecaptchaFieldHandle,
} from "../components/RecaptchaField";

export default function LoginPage() {
  const { session, signIn } = useAuthSession();
  const { state } = useLocation();
  const registeredEmail =
    typeof state?.registeredEmail === "string" ? state.registeredEmail : null;
  const accountMessage =
    typeof state?.accountMessage === "string" ? state.accountMessage : null;
  const [email, setEmail] = useState(registeredEmail ?? "");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingVerification, setPendingVerification] = useState(
    state?.requiresEmailVerification === true,
  );
  const [captchaToken, setCaptchaToken] = useState("");
  const captchaRef = useRef<RecaptchaFieldHandle>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || session.status === "checking") return;

    if (recaptchaEnabled && !captchaToken) {
      setError("Completá la verificación de que no sos un robot.");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      await signIn(
        email.trim(),
        password,
        recaptchaEnabled ? captchaToken : undefined,
      );
    } catch (failure) {
      captchaRef.current?.reset();
      if (failure instanceof ApiError && failure.status === 403)
        setPendingVerification(true);
      setError(
        failure instanceof ApiError
          ? failure.message
          : "No pudimos conectarnos con el servidor. Volvé a intentar.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (session.status === "signedIn")
    return <Navigate to={state?.returnTo === "/torne-xitos" ? "/torne-xitos" : "/"} replace />;

  const disabled = submitting || session.status === "checking";

  return (
    <main className="app-shell auth-page">
      <header className="form-header">
        <h1>Iniciar sesión</h1>
      </header>

      <form
        className="form-card"
        onSubmit={handleSubmit}
        aria-busy={submitting}
      >
        {(registeredEmail || accountMessage) && !error && (
          <p
            className="form-feedback feedback-success auth-registration-notice"
            role="status"
          >
            {accountMessage ??
              (pendingVerification
                ? "Tu cuenta se creó. Revisá tu correo para confirmarla."
                : "Tu cuenta se creó. Ya podés iniciar sesión.")}
          </p>
        )}
        <div className="auth-form-fields">
          <div className="form-field">
            <label htmlFor="login-email">Correo electrónico</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={disabled}
            />
          </div>
          <div className="form-field">
            <label htmlFor="login-password">Contraseña</label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={100}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={disabled}
            />
            <Link
              className="secondary-link"
              to="/forgot-password"
              state={{ email }}
            >
              Olvidé mi contraseña
            </Link>
          </div>
          <RecaptchaField
            ref={captchaRef}
            id="login-recaptcha"
            onTokenChange={setCaptchaToken}
          />
        </div>

        {error && (
          <p className="form-feedback feedback-error" role="alert">
            {error}
          </p>
        )}
        {pendingVerification && (
          <Link
            className="secondary-link"
            to="/resend-verification"
            state={{ email }}
          >
            Reenviar correo de verificación
          </Link>
        )}

        <div className="form-actions">
          <Link className="secondary-link" to="/register">
            Registrarse
          </Link>
          <button className="primary-button" type="submit" disabled={disabled}>
            {submitting ? "Iniciando sesión…" : "Iniciar sesión"}
          </button>
        </div>
      </form>
    </main>
  );
}
