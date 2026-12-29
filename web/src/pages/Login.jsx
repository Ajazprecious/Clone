import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowLeft,
  Loader2,
  CheckCircle2,
  Gift,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { fooda } from "@/api/client";

const LOGO = "/brand/dca26683562c.png";

/** Only allow redirects back into this app. */
function safeNext() {
  const n =
    new URLSearchParams(window.location.search).get("next") || "/CustomerHome";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/Login")
    ? n
    : "/CustomerHome";
}

function errorText(err, fallback) {
  const d = err?.response?.data || err?.data;
  return d?.detail || d?.message || err?.message || fallback;
}

function withTimeout(promise, ms, message) {
  let timeout;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timeout = window.setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => window.clearTimeout(timeout));
}

function initialReferralCode() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl =
      params.get("ref") || params.get("referral_code") || "";
    const code = (
      fromUrl ||
      sessionStorage.getItem("fooda-referral-code") ||
      ""
    ).trim();
    if (fromUrl) sessionStorage.setItem("fooda-referral-code", code);
    return code;
  } catch {
    return "";
  }
}

function googleErrorText(err) {
  if (err?.code === "auth/unauthorized-domain")
    return "Add this website's domain to Firebase Authorized domains.";
  if (err?.code === "auth/operation-not-allowed")
    return "Enable Google as a sign-in provider in Firebase Authentication.";
  if (
    err?.message?.toLowerCase().includes("cancel") ||
    err?.code?.toLowerCase().includes("cancel")
  )
    return "Google sign-in was cancelled.";
  if (err?.code === "auth/popup-blocked")
    return "Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.";
  return errorText(err, "Could not sign in with Google. Please try again.");
}

export default function Login() {
  const initialMode =
    new URLSearchParams(window.location.search).get("mode") === "signup"
      ? "signup"
      : "login";
  const [mode, setMode] = useState(initialMode); // login | signup | verify | forgot | sent
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [firebaseConfig, setFirebaseConfig] = useState(null);
  const [firebaseConfigLoaded, setFirebaseConfigLoaded] = useState(false);
  const [googleAuth, setGoogleAuth] = useState(null);
  const [googleAuthStatus, setGoogleAuthStatus] = useState("loading");
  const [referralCode, setReferralCode] = useState(initialReferralCode);

  // Gold strip behind the phone's clock while on this screen
  useEffect(() => {
    document.documentElement.classList.add("gold-top");
    return () => document.documentElement.classList.remove("gold-top");
  }, []);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      setGoogleAuth({ native: true });
      setGoogleAuthStatus("ready");
      setFirebaseConfigLoaded(true);
      return;
    }

    let active = true;
    withTimeout(
      fooda.auth.firebaseConfig(),
      15000,
      "Timed out loading Google sign-in configuration. Please refresh and try again.",
    )
      .then(({ firebase_config }) => {
        if (active) {
          setFirebaseConfig(firebase_config);
          if (!firebase_config) setGoogleAuthStatus("unavailable");
        }
      })
      .catch((err) => {
        if (active) {
          setGoogleAuthStatus("error");
          setError(errorText(err, "Could not load Firebase sign-in."));
        }
      })
      .finally(() => {
        if (active) setFirebaseConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!firebaseConfig) return;
    let active = true;
    async function initializeGoogleAuth() {
      try {
        const [
          { getApps, initializeApp },
          {
            GoogleAuthProvider,
            getAuth,
            signInWithPopup,
          },
        ] = await withTimeout(
          Promise.all([import("firebase/app"), import("firebase/auth")]),
          15000,
          "Timed out loading Google sign-in. Please refresh and try again.",
        );
        const app =
          getApps().find(
            (candidate) =>
              candidate.options.projectId === firebaseConfig.projectId,
          ) || initializeApp(firebaseConfig);
        const auth = getAuth(app);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        if (active) {
          setGoogleAuth({ auth, provider, signInWithPopup });
          setGoogleAuthStatus("ready");
        }
      } catch (err) {
        if (active) {
          setGoogleAuthStatus("error");
          setError(googleErrorText(err));
        }
      }
    }

    initializeGoogleAuth();
    return () => {
      active = false;
    };
  }, [firebaseConfig]);

  // Already signed in? Go straight in.
  useEffect(() => {
    if (fooda.auth.hasToken?.()) {
      fooda.auth
        .isAuthenticated()
        .then((ok) => {
          if (ok) window.location.replace(safeNext());
        })
        .catch(() => {});
    }
  }, []);

  const go = (m) => {
    setError("");
    setMode(m);
  };

  const finishLogin = async () => {
    await fooda.auth.loginViaEmailPassword(email.trim(), password);
    if (name.trim()) {
      try {
        await fooda.auth.updateMe({ full_name: name.trim() });
      } catch {
        /* name can be set later */
      }
    }
    window.location.replace(safeNext());
  };

  const onLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await finishLogin();
    } catch (err) {
      const msg = errorText(err, "Could not log in. Please try again.");
      if (/verif/i.test(msg)) {
        try {
          await fooda.auth.resendVerification(email.trim());
        } catch {
          /* ignore */
        }
        go("verify");
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const onSignup = async (e) => {
    e.preventDefault();
    if (password.length < 8) {
      setError("Use at least 8 characters for your password.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await fooda.auth.register({
        email: email.trim(),
        password,
        full_name: name.trim(),
        ...(referralCode.trim()
          ? { referral_code: referralCode.trim().toUpperCase() }
          : {}),
      });
      sessionStorage.removeItem("fooda-referral-code");
      go("verify");
    } catch (err) {
      setError(
        errorText(err, "Could not create your account. Please try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  const onForgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await fooda.auth.resetPasswordRequest(email.trim());
      go("sent");
    } catch (err) {
      setError(
        errorText(err, "Could not send the reset link. Please try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  const onGoogleSignIn = async () => {
    if (!googleAuth || busy) return;
    setBusy(true);
    setError("");
    try {
      let idToken;
      if (Capacitor.isNativePlatform()) {
        const result = await FirebaseAuthentication.signInWithGoogle();
        if (!result.user) throw new Error("Google did not return a signed-in user.");
        ({ token: idToken } = await FirebaseAuthentication.getIdToken());
      } else {
        const result = await googleAuth.signInWithPopup(
          googleAuth.auth,
          googleAuth.provider,
        );
        idToken = await result.user.getIdToken();
      }
      await fooda.auth.loginViaFirebase(
        idToken,
        referralCode.trim().toUpperCase() || undefined,
      );
      sessionStorage.removeItem("fooda-referral-code");
      if (Capacitor.isNativePlatform()) {
        localStorage.setItem("fooda-native-firebase-session", "true");
      }
      window.location.replace(safeNext());
    } catch (err) {
      setError(googleErrorText(err));
      setBusy(false);
    }
  };

  const compactHero = mode === "verify" || mode === "forgot" || mode === "sent";

  return (
    <div className="min-h-screen bg-[#F5B700] flex flex-col">
      <Hero compact={compactHero} />

      <div className="flex-1 bg-white rounded-t-[28px] -mt-6 relative z-10 px-6 pt-7 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
        <div className="max-w-sm mx-auto">
          <AnimatePresence mode="wait">
            {(mode === "login" || mode === "signup") && (
              <motion.div
                key="auth"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.12 }}
              >
                <Tabs mode={mode} onChange={go} />

                <h1 className="text-[24px] font-semibold text-gray-900 mt-6 leading-tight">
                  {mode === "login" ? "Welcome back" : "Create your account"}
                </h1>
                <p className="text-[14px] text-gray-500 mt-1">
                  {mode === "login"
                    ? "Log in to order your favourite meals."
                    : "Hot meals from the best kitchens in Sokoto."}
                </p>

                <form
                  onSubmit={mode === "login" ? onLogin : onSignup}
                  className="mt-6 space-y-3"
                >
                  {mode === "signup" && (
                    <>
                      <Field
                        icon={User}
                        type="text"
                        value={name}
                        onChange={setName}
                        placeholder="Full name"
                        autoComplete="name"
                        required
                      />
                      <Field
                        icon={Gift}
                        type="text"
                        value={referralCode}
                        onChange={setReferralCode}
                        placeholder="Referral code (optional)"
                        autoComplete="off"
                      />
                    </>
                  )}
                  <Field
                    icon={Mail}
                    type="email"
                    value={email}
                    onChange={setEmail}
                    placeholder="Email address"
                    autoComplete="email"
                    required
                  />
                  <Field
                    icon={Lock}
                    type={showPw ? "text" : "password"}
                    value={password}
                    onChange={setPassword}
                    placeholder={
                      mode === "signup"
                        ? "Password (8+ characters)"
                        : "Password"
                    }
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    required
                    right={
                      <button
                        type="button"
                        onClick={() => setShowPw((v) => !v)}
                        aria-label={showPw ? "Hide password" : "Show password"}
                        className="p-1.5 -mr-1 text-gray-500"
                      >
                        {showPw ? (
                          <EyeOff className="w-[18px] h-[18px]" />
                        ) : (
                          <Eye className="w-[18px] h-[18px]" />
                        )}
                      </button>
                    }
                  />

                  {mode === "login" && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => go("forgot")}
                        className="text-[13px] font-semibold text-fooda-red"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}

                  <ErrorLine text={error} />

                  <PrimaryButton busy={busy}>
                    {mode === "login" ? "Log in" : "Create account"}
                  </PrimaryButton>
                </form>

                <div className="mt-5">
                  <div className="flex items-center gap-3 text-xs text-gray-400">
                    <span className="h-px flex-1 bg-gray-200" />
                    <span>or continue with</span>
                    <span className="h-px flex-1 bg-gray-200" />
                  </div>
                  {googleAuth || firebaseConfig ? (
                    <button
                      type="button"
                      onClick={onGoogleSignIn}
                      disabled={busy || !googleAuth}
                      className="mt-4 flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-gray-300 bg-white font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-60"
                    >
                      {busy ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <svg
                          viewBox="0 0 48 48"
                          className="h-5 w-5"
                          aria-hidden="true"
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.74 7.18l7.19 5.59c4.2-3.87 6.59-9.57 6.59-17.24Z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59a14.4 14.4 0 0 1-.75-4.59c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19Z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.19-5.59c-2 1.34-4.56 2.13-8.71 2.13-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 43.62 14.62 48 24 48Z"
                          />
                        </svg>
                      )}
                      {googleAuthStatus === "ready"
                        ? "Continue with Google"
                        : googleAuthStatus === "error"
                          ? "Google sign-in unavailable"
                          : googleAuthStatus === "unavailable"
                            ? "Google sign-in not configured"
                            : "Loading Google sign-in…"}
                    </button>
                  ) : (
                    <p className="mt-4 text-center text-sm text-gray-500">
                      {googleAuthStatus === "error"
                        ? "Google sign-in could not be loaded."
                        : firebaseConfigLoaded
                          ? "Google sign-in is not configured yet."
                          : "Loading Google sign-in…"}
                    </p>
                  )}
                </div>

                <p className="text-[12px] text-gray-400 text-center mt-6 leading-relaxed">
                  By continuing you agree to Fooda Naija's terms of service and
                  privacy policy.
                </p>
              </motion.div>
            )}

            {mode === "verify" && (
              <motion.div
                key="verify"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.12 }}
              >
                <BackLink onClick={() => go("signup")} />
                <h1 className="text-[24px] font-semibold text-gray-900 mt-4 leading-tight">
                  Check your email
                </h1>
                <p className="text-[14px] text-gray-500 mt-1">
                  If your address is eligible, a verification link will be sent
                  to{" "}
                  <span className="font-semibold text-gray-900">{email}</span>
                </p>
                <p className="text-sm text-gray-500 my-5">
                  Open the link in your email to verify your account, then
                  return here to sign in.
                </p>
                <button
                  type="button"
                  className="w-full h-12 rounded-xl f-btn-gold"
                  onClick={() => go("login")}
                >
                  Back to log in
                </button>
                <ErrorLine text={error} />
                {busy && (
                  <p className="flex items-center justify-center gap-2 text-[14px] text-gray-500 mt-4">
                    <Loader2 className="w-4 h-4 animate-spin" /> Verifying…
                  </p>
                )}
                <ResendLink email={email} />
              </motion.div>
            )}

            {mode === "forgot" && (
              <motion.div
                key="forgot"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.12 }}
              >
                <BackLink onClick={() => go("login")} />
                <h1 className="text-[24px] font-semibold text-gray-900 mt-4 leading-tight">
                  Reset your password
                </h1>
                <p className="text-[14px] text-gray-500 mt-1">
                  Enter your email and we'll send you a link to set a new
                  password.
                </p>
                <form onSubmit={onForgot} className="mt-6 space-y-3">
                  <Field
                    icon={Mail}
                    type="email"
                    value={email}
                    onChange={setEmail}
                    placeholder="Email address"
                    autoComplete="email"
                    required
                  />
                  <ErrorLine text={error} />
                  <PrimaryButton busy={busy}>Send reset link</PrimaryButton>
                </form>
              </motion.div>
            )}

            {mode === "sent" && (
              <motion.div
                key="sent"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12 }}
                className="text-center pt-4"
              >
                <motion.div
                  initial={{ scale: 0.5 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 300, damping: 15 }}
                >
                  <CheckCircle2 className="w-14 h-14 mx-auto text-[#0B4D33] dark:text-[#4ADE80]" />
                </motion.div>
                <h1 className="text-[22px] font-semibold text-gray-900 mt-4">
                  Check your inbox
                </h1>
                <p className="text-[14px] text-gray-500 mt-1">
                  If an account exists for {email}, a reset link is on its way.
                </p>
                <button
                  type="button"
                  onClick={() => go("login")}
                  className="w-full h-12 rounded-xl f-btn-gold font-semibold text-[15px] mt-7 press"
                >
                  Back to log in
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

/* ---------- pieces ---------- */

function Hero({ compact }) {
  return (
    <motion.div
      layout
      className={`relative overflow-hidden flex-shrink-0 pt-[calc(1.25rem+var(--sat))] px-6 ${compact ? "pb-12" : "pb-10"}`}
      transition={{ type: "spring", stiffness: 220, damping: 30 }}
    >
      {/* soft rings */}
      <span className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-white/15" />
      <span className="absolute -left-20 top-24 w-48 h-48 rounded-full bg-white/10" />

      <div className="relative flex items-center justify-center">
        <div className="bg-white rounded-2xl px-4 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
          <img
            src={LOGO}
            alt="Fooda Naija"
            className="h-9 w-auto object-contain"
          />
        </div>
      </div>

      <AnimatePresence>
        {!compact && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="relative"
          >
            <p className="text-center text-[#111] text-[15px] font-semibold mt-4">
              Sokoto's favourite meals, delivered hot.
            </p>
            <RiderScene />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function RiderScene() {
  return (
    <svg
      viewBox="0 0 340 110"
      className="w-full max-w-[340px] mx-auto block mt-2 overflow-visible"
      aria-hidden="true"
    >
      {/* road */}
      <path
        d="M-10 92 Q 90 62 170 80 T 350 70"
        fill="none"
        stroke="#111"
        strokeOpacity="0.12"
        strokeWidth="16"
        strokeLinecap="round"
      />
      <path
        d="M-10 92 Q 90 62 170 80 T 350 70"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.85"
        strokeWidth="2"
        strokeDasharray="8 10"
        className="lg-road"
      />
      {/* skyline blocks */}
      <g fill="#fff" fillOpacity="0.28">
        <rect x="22" y="30" width="26" height="34" rx="5" />
        <rect x="54" y="18" width="20" height="46" rx="5" />
        <rect x="250" y="24" width="24" height="40" rx="5" />
        <rect x="280" y="36" width="30" height="28" rx="5" />
      </g>
      {/* plate pin */}
      <g transform="translate(300 40)">
        <path
          d="M0 22C0 22 12 10 12 1A12 12 0 1 0 -12 1c0 9 12 21 12 21Z"
          fill="#E5383B"
          stroke="#fff"
          strokeWidth="2.5"
        />
        <circle cx="0" cy="0" r="4.5" fill="#fff" />
      </g>
      {/* rider rides back and forth along the road */}
      <g>
        <animateMotion
          dur="6s"
          repeatCount="indefinite"
          path="M-10 92 Q 90 62 170 80 T 350 70"
          keyPoints="0;0.82;0.82"
          keyTimes="0;0.85;1"
          calcMode="linear"
        />
        <g className="fs-bob">
          <ellipse
            cx="0"
            cy="22"
            rx="14"
            ry="3"
            fill="#000"
            fillOpacity="0.12"
          />
          <g transform="translate(-24 -22) scale(0.95)">
            <rect
              x="3"
              y="11"
              width="15"
              height="13"
              rx="3"
              fill="#fff"
              stroke="#111"
              strokeWidth="2"
            />
            <circle
              cx="12"
              cy="36"
              r="6"
              fill="none"
              stroke="#111"
              strokeWidth="3"
            />
            <circle
              cx="38"
              cy="36"
              r="6"
              fill="none"
              stroke="#111"
              strokeWidth="3"
            />
            <path
              d="M12 36 L19 27 H31 L38 36"
              fill="none"
              stroke="#111"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d="M31 27 L34 21 H38"
              fill="none"
              stroke="#111"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <path
              d="M21 26 L25 16"
              stroke="#E5383B"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <path
              d="M25 18 L33 21"
              stroke="#E5383B"
              strokeWidth="3.4"
              strokeLinecap="round"
            />
            <circle cx="26.5" cy="10" r="5.2" fill="#E5383B" />
          </g>
        </g>
      </g>
    </svg>
  );
}

function Tabs({ mode, onChange }) {
  return (
    <div className="relative grid grid-cols-2 p-1 rounded-xl bg-gray-100">
      <motion.span
        className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-[10px] bg-white shadow-sm"
        animate={{ x: mode === "login" ? "0%" : "100%" }}
        transition={{ type: "spring", stiffness: 400, damping: 34 }}
      />
      {[
        ["login", "Log in"],
        ["signup", "Sign up"],
      ].map(([m, label]) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={`relative h-10 text-[14px] font-semibold transition-colors ${mode === m ? "text-gray-900" : "text-gray-500"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Field({ icon: Icon, value, onChange, right, ...props }) {
  return (
    <label className="flex items-center gap-2.5 h-[52px] px-3.5 rounded-xl border border-gray-200 bg-white focus-within:border-fooda-gold focus-within:ring-1 focus-within:ring-fooda-gold transition-colors">
      <Icon className="w-[18px] h-[18px] text-gray-400 flex-shrink-0" />
      <input
        {...props}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-gray-900 placeholder:text-gray-400"
      />
      {right}
    </label>
  );
}

function PrimaryButton({ busy, children }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="w-full h-12 rounded-xl f-btn-gold font-semibold text-[15px] flex items-center justify-center gap-2 press mt-1"
    >
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : children}
    </button>
  );
}

function ErrorLine({ text }) {
  return (
    <AnimatePresence>
      {text && (
        <motion.p
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="text-[13px] text-fooda-red font-medium text-center pt-1"
          role="alert"
        >
          {text}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

function BackLink({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 text-[14px] font-semibold text-gray-500 -ml-1 press"
    >
      <ArrowLeft className="w-4 h-4" /> Back
    </button>
  );
}

function ResendLink({ email }) {
  const [sent, setSent] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="mt-5 text-center text-sm">
      <button
        type="button"
        onClick={async () => {
          try {
            await fooda.auth.resendVerification(email.trim());
            setSent(true);
          } catch (e) {
            setError(e.message);
          }
        }}
      >
        {sent
          ? "If eligible, another verification link is on its way."
          : "Resend verification link"}
      </button>
      {error && <p>{error}</p>}
    </div>
  );
}
