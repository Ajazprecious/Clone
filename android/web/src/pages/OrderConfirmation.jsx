import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createPageUrl } from "../utils";
import { fooda } from "@/api/client";
import { markCartCompleted } from "@/lib/trackAbandonedCart";
import { motion } from "framer-motion";
import { Check, X, Loader2, Home } from "lucide-react";
import confetti from "canvas-confetti";
import ErrorBoundary from "../components/ErrorBoundary";
import { EASE_NATIVE } from "@/components/ui/motion";

// Landing page after the Flutterwave Standard (redirect) checkout.
// Flutterwave redirects here with ?transaction_id=...&status=...&tx_ref=...
export default function OrderConfirmation() {
  const [status, setStatus] = useState("verifying"); // verifying | success | failed
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    let timer;
    const pause = (ms) =>
      new Promise((resolve) => {
        timer = setTimeout(resolve, ms);
      });
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        let pending = null;
        try {
          pending = JSON.parse(
            localStorage.getItem("pending_payment") || "null",
          );
        } catch {}
        const transaction = params.get("transaction_id");
        const checkoutId = params.get("checkout_id") || pending?.checkout_id;
        const providerStatus = params.get("status")?.toLowerCase();
        let verified = false;
        const wasCancelled = ["cancelled", "canceled", "failed"].includes(
          providerStatus,
        );
        if (checkoutId) {
          const current = await fooda.checkout.get(checkoutId);
          verified = current.status === "paid";
        }
        if (!verified && wasCancelled)
          throw new Error(
            "The payment was cancelled or not completed. Your order has not been placed.",
          );
        if (transaction) {
          if (!verified) {
            try {
              const result = await fooda.payments.verify(transaction);
              verified = result.success === true;
            } catch (e) {
              if (!checkoutId) throw e;
            }
          }
        }
        if (!verified && checkoutId) {
          for (let i = 0; i < 12 && active; i++) {
            try {
              const result = await fooda.payments.verifyCheckout(checkoutId);
              if (result.success === true) {
                verified = true;
                break;
              }
            } catch (e) {
              if (e.status === 401) throw e;
            }
            const current = await fooda.checkout.get(checkoutId);
            if (current.status === "paid") {
              verified = true;
              break;
            }
            await pause(1500);
          }
        }
        if (!active) return;
        if (!verified)
          throw new Error(
            "Your payment is not confirmed yet. Your cart is saved. Check your order history before retrying payment.",
          );
        await markCartCompleted();
        localStorage.removeItem("pending_payment");
        localStorage.removeItem("fooda-promo-code");
        localStorage.removeItem("cart");
        sessionStorage.removeItem("fooda-checkout-attempt");
        setStatus("success");
        confetti({ particleCount: 80, spread: 65, origin: { y: 0.6 } });
        timer = setTimeout(() => window.location.assign("/OrderHistory"), 3000);
      } catch (e) {
        if (active) {
          setStatus("failed");
          setMessage(
            e.status === 401 ? "Sign in to check this payment." : e.message,
          );
        }
      }
    })();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        {status === "verifying" && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_NATIVE }}
            className="text-center"
          >
            <div className="w-20 h-20 rounded-full f-tint-gold flex items-center justify-center mx-auto mb-5">
              <Loader2 className="w-9 h-9 f-text-gold animate-spin" />
            </div>
            <h2 className="text-[20px] font-semibold text-gray-900 mb-1">
              Confirming your payment…
            </h2>
            <p className="text-gray-500 text-sm">Please keep this page open.</p>
          </motion.div>
        )}

        {status === "success" && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3, ease: EASE_NATIVE }}
            className="text-center max-w-sm w-full"
          >
            <motion.div
              initial={{ scale: 0, rotate: -30 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{
                type: "spring",
                stiffness: 260,
                damping: 18,
                delay: 0.05,
              }}
              className="w-20 h-20 rounded-full bg-fooda-gold flex items-center justify-center mx-auto mb-5"
            >
              <Check className="w-10 h-10 f-on-gold" strokeWidth={3} />
            </motion.div>
            <h2 className="text-[22px] font-semibold text-gray-900 mb-1">
              Order placed!
            </h2>
            <p className="text-gray-500 text-sm mb-5">
              Your payment went through and your order is with the restaurant.
            </p>
            <div className="rounded-2xl p-4 text-left f-tint-green space-y-1">
              <p className="text-[13px] font-semibold f-text-green">
                ✓ The restaurant will accept it shortly
              </p>
              <p className="text-[12px] f-text-green">
                We'll notify you as your order is accepted and on its way.
              </p>
            </div>
            <Link
              to={createPageUrl("OrderHistory")}
              className="mt-5 h-12 rounded-2xl flex items-center justify-center text-[14px] font-semibold uppercase tracking-wide f-btn-gold press"
            >
              Track my order
            </Link>
            <p className="text-[12px] text-gray-400 mt-3">
              Taking you to your orders…
            </p>
          </motion.div>
        )}

        {status === "failed" && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_NATIVE }}
            className="text-center max-w-sm w-full"
          >
            <div className="w-20 h-20 rounded-full f-tint-red flex items-center justify-center mx-auto mb-5">
              <X className="w-10 h-10 f-text-red" strokeWidth={3} />
            </div>
            <h2 className="text-[22px] font-semibold text-gray-900 mb-1">
              Payment not confirmed
            </h2>
            <p className="text-gray-500 text-sm mb-6">{message}</p>
            <div className="flex flex-col gap-2.5">
              <Link
                to={createPageUrl("OrderHistory")}
                className="h-12 rounded-2xl flex items-center justify-center text-[14px] font-semibold uppercase tracking-wide f-btn-gold press"
              >
                View my orders
              </Link>
              <Link
                to={createPageUrl("CustomerHome")}
                className="h-12 rounded-2xl flex items-center justify-center gap-2 text-[14px] font-semibold f-btn-outline press"
              >
                <Home className="w-4 h-4" /> Back to home
              </Link>
            </div>
          </motion.div>
        )}
      </div>
    </ErrorBoundary>
  );
}
