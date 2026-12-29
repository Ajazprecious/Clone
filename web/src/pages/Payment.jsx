import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fooda } from "@/api/client";

export default function Payment() {
  const id = new URLSearchParams(window.location.search).get("checkout_id");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) {
      setError("Missing checkout. Return to checkout.");
      return;
    }

    let active = true;
    fooda.payments
      .initiate(id)
      .then(({ redirect_url }) => {
        if (active && redirect_url) window.location.assign(redirect_url);
      })
      .catch((e) => {
        if (e.status === 401)
          fooda.auth.redirectToLogin(
            "/Payment?checkout_id=" + encodeURIComponent(id),
          );
        else if (active) setError(e.message);
      });

    return () => {
      active = false;
    };
  }, [id]);

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <section className="mx-auto mt-16 max-w-lg rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm">
        <h1 className="text-2xl font-bold">Redirecting to Flutterwave</h1>
        <p className="mt-2 text-sm text-gray-500" role="status">
          Your payment methods will be available on Flutterwave’s secure
          checkout.
        </p>
        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
          </div>
        )}
        {error && (
          <Link to="/Checkout" className="mt-5 inline-block text-amber-700">
            Return to checkout
          </Link>
        )}
      </section>
    </main>
  );
}
