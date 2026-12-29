import React, { useState } from "react";
import { Link } from "react-router-dom";
import { fooda } from "@/api/client";
export default function EmailAction({ reset = false }) {
  const [token] = useState(
      () =>
        new URLSearchParams(window.location.hash.slice(1)).get("token") || "",
    ),
    [password, setPassword] = useState(""),
    [done, setDone] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (reset) await fooda.auth.resetPassword(token, password);
      else await fooda.auth.verifyEmail(token);
      setDone(true);
      history.replaceState(null, "", window.location.pathname);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-[#F5B700] flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-3xl bg-white p-7 shadow-lg">
        <img
          src="/brand/dca26683562c.png"
          alt="Fooda Naija"
          className="h-12 object-contain mb-6"
        />
        <h1 className="text-2xl font-semibold">
          {done
            ? reset
              ? "Password updated"
              : "Email verified"
            : reset
              ? "Choose a new password"
              : "Verify your email"}
        </h1>
        {done ? (
          <p className="my-5">
            You can now sign in with your email and password.
          </p>
        ) : !token ? (
          <p className="my-5">
            This link is missing its verification token. Request a new link from
            the login page.
          </p>
        ) : (
          <form onSubmit={submit} className="my-5 space-y-4">
            {reset && (
              <label className="block">
                New password
                <input
                  className="block w-full border rounded-xl p-3 mt-2"
                  type="password"
                  minLength={8}
                  maxLength={128}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <span className="text-xs text-gray-500">
                  Use at least 8 characters.
                </span>
              </label>
            )}
            {error && (
              <p role="alert" className="text-red-600">
                {error}
              </p>
            )}
            <button
              disabled={busy}
              className="w-full rounded-xl bg-[#F5B700] p-3 font-semibold"
            >
              {busy ? "Please wait…" : reset ? "Set password" : "Verify email"}
            </button>
          </form>
        )}
        <Link to="/Login" className="text-sm underline">
          Back to log in
        </Link>
      </section>
    </main>
  );
}
