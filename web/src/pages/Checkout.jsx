import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { createPageUrl } from "../utils";
import { fooda } from "@/api/client";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, X, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

import DrinkUpsell from "../components/customer/DrinkUpsell";
import ErrorBoundary from "../components/ErrorBoundary";
import { EASE_NATIVE } from "@/components/ui/motion";
import { usePlatformSettings } from "../hooks/usePlatformSettings";
import { PageHeader } from "../components/fooda/ui";
import { useSavedLocation } from "../components/fooda/LocationGate";
import { isFarDeliveryArea } from "@/lib/sokotoAreas";
import { loadFlutterwaveInline } from "@/lib/flutterwaveInline";

export default function Checkout() {
  const { settings, getVASForSubtotal, calculateTotalVAS, getDeliveryFee } =
    usePlatformSettings();
  // Delivery fee depends on the area the customer picked (Airport / UDUS Main Campus cost more)
  const savedLocation = useSavedLocation();
  const deliveryArea = savedLocation?.area || "";
  const isFarArea = isFarDeliveryArea(deliveryArea);
  const deliveryFeePerRestaurant = getDeliveryFee(deliveryArea);
  // Read the cart straight away so checkout opens with the items, not an empty screen
  const [cart, setCart] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("cart") || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [user, setUser] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [paymentFlow, setPaymentFlow] = useState("inline");
  const [paymentFlowLocked, setPaymentFlowLocked] = useState(false);
  const [paymentAttemptStarted, setPaymentAttemptStarted] = useState(false);
  const [inlineCheckoutId, setInlineCheckoutId] = useState(null);
  const [selectedDrinks, setSelectedDrinks] = useState([]);
  const [promoCode, setPromoCode] = useState("");
  const [referralRewards, setReferralRewards] = useState([]);
  const [appliedPromo, setAppliedPromo] = useState(() => {
    const code = localStorage.getItem("fooda-promo-code");
    return code ? { code } : null;
  });
  const [serverQuote, setServerQuote] = useState(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [formData, setFormData] = useState({
    customer_name: "",
    customer_email: "",
    customer_phone: "",
    delivery_address: "",
    notes: "",
  });

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    let userData;
    try {
      userData = await fooda.auth.me();
    } catch (e) {
      fooda.auth.redirectToLogin(window.location.href);
      return;
    }
    setUser(userData);
    setFormData((prev) => ({
      ...prev,
      customer_name: prev.customer_name || userData.full_name || "",
      customer_email: prev.customer_email || userData.email || "",
    }));
    try {
      setReferralRewards(await fooda.referrals.rewards());
    } catch {
      setPromoError("Could not load referral coupons");
    }

    // Saved address is a nice-to-have — never block checkout if it fails
    try {
      const savedAddresses = await fooda.entities.SavedAddress.filter({
        user_email: userData.email,
      });
      const defaultAddress =
        savedAddresses.find((a) => a.is_default) || savedAddresses[0];
      if (defaultAddress?.address) {
        setFormData((prev) => ({
          ...prev,
          delivery_address: prev.delivery_address || defaultAddress.address,
        }));
      }
    } catch (e) {
      console.warn("Could not load saved addresses:", e);
    }
  };

  const handleAddDrink = (drink, delta) => {
    setSelectedDrinks((prev) => {
      const existing = prev.find((d) => d.id === drink.id);
      if (existing) {
        const newQuantity = existing.quantity + delta;
        if (newQuantity <= 0) {
          return prev.filter((d) => d.id !== drink.id);
        }
        return prev.map((d) =>
          d.id === drink.id ? { ...d, quantity: newQuantity } : d,
        );
      } else if (delta > 0) {
        return [...prev, { ...drink, quantity: delta }];
      }
      return prev;
    });
  };

  const payloadFor = (code = appliedPromo?.code, preview = false) => ({
    items: cart.map((item) => ({
      item_id: item.item_id || item.id,
      quantity: item.quantity,
      selected_extra_ids: item.selected_extra_ids || [],
    })),
    drinks: selectedDrinks.map((drink) => ({
      drink_id: drink.id,
      quantity: drink.quantity,
    })),
    delivery_address:
      formData.delivery_address || (preview ? "Preview address" : ""),
    delivery_area: deliveryArea || "Sokoto",
    customer_phone: formData.customer_phone || (preview ? "00000000000" : ""),
    notes: formData.notes,
    ...(code ? { promo_code: code } : {}),
  });
  useEffect(() => {
    if (!user || !cart.length) return;
    let active = true;
    setQuoteLoading(true);
    const timer = setTimeout(async () => {
      try {
        const q = await fooda.checkout.quote(
          payloadFor(appliedPromo?.code, true),
        );
        if (active) {
          setServerQuote(q);
          setQuoteError("");
        }
      } catch (e) {
        if (active) {
          setServerQuote(null);
          setQuoteError(e.message);
        }
      } finally {
        if (active) setQuoteLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    user?.id,
    cart,
    selectedDrinks,
    deliveryArea,
    appliedPromo?.code,
    formData.delivery_address,
    formData.customer_phone,
  ]);
  const applyPromoCodeValue = async (value) => {
    if (!value.trim()) return setPromoError("Enter a promo code");
    setPromoLoading(true);
    setPromoError("");
    try {
      const code = value.trim().toUpperCase();
      const q = await fooda.checkout.quote(payloadFor(code, true));
      setAppliedPromo({ code });
      localStorage.setItem("fooda-promo-code", code);
      setServerQuote(q);
      setPromoCode("");
    } catch (e) {
      setPromoError(e.message);
    } finally {
      setPromoLoading(false);
    }
  };
  const applyPromoCode = () => applyPromoCodeValue(promoCode);
  const removePromoCode = () => {
    setAppliedPromo(null);
    localStorage.removeItem("fooda-promo-code");
    setPromoCode("");
    setPromoError("");
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (processing) return;
    if (
      !formData.customer_phone ||
      !formData.delivery_address ||
      !cart.length
    ) {
      toast.error("Enter your phone number and delivery address");
      return;
    }
    if (!/^[0-9+\s-]{10,16}$/.test(formData.customer_phone)) {
      toast.error("Enter a valid phone number");
      return;
    }
    setProcessing(true);
    let activeCheckoutId;
    try {
      if (paymentFlow === "inline") await loadFlutterwaveInline();
      const body = payloadFor();
      const fingerprint = JSON.stringify(body);
      let attempt;
      try {
        attempt = JSON.parse(
          sessionStorage.getItem("fooda-checkout-attempt") || "null",
        );
      } catch {}
      if (!attempt || attempt.fingerprint !== fingerprint) {
        attempt = { fingerprint, key: crypto.randomUUID() };
        sessionStorage.setItem(
          "fooda-checkout-attempt",
          JSON.stringify(attempt),
        );
      }
      if (
        formData.customer_name.trim() &&
        formData.customer_name !== user.full_name
      )
        await fooda.auth.updateMe({ full_name: formData.customer_name.trim() });
      const checkout = await fooda.checkout.create(body, attempt.key);
      activeCheckoutId = checkout.id;
      setServerQuote(checkout.snapshot);
      localStorage.setItem(
        "pending_payment",
        JSON.stringify({ checkout_id: checkout.id, tx_ref: checkout.tx_ref }),
      );
      if (checkout.status === "paid") {
        window.location.assign(
          "/OrderConfirmation?checkout_id=" + encodeURIComponent(checkout.id),
        );
        return;
      }
      const confirmationUrl =
        "/OrderConfirmation?checkout_id=" + encodeURIComponent(checkout.id);
      if (paymentFlow === "inline") {
        const payment = await fooda.payments.prepareInline(checkout.id);
        if (payment.status === "paid") {
          window.location.assign(confirmationUrl);
          return;
        }
        if (payment.status !== "ready")
          throw new Error("Flutterwave did not prepare this payment");
        setPaymentFlowLocked(true);
        let modal;
        let verificationInProgress = false;
        modal = window.FlutterwaveCheckout({
          public_key: payment.public_key,
          tx_ref: payment.tx_ref,
          amount: payment.amount,
          currency: payment.currency,
          payment_options: payment.payment_options,
          customer: payment.customer,
          customizations: payment.customizations,
          callback: async (result) => {
            if (verificationInProgress) return;
            verificationInProgress = true;
            try {
              if (
                result?.transaction_id === undefined ||
                result.transaction_id === null ||
                result.transaction_id === ""
              )
                throw new Error("Flutterwave did not return a transaction ID");
              const verification = await fooda.payments.verify(
                result.transaction_id,
              );
              if (
                !verification.success &&
                verification.status !== "pending"
              )
                throw new Error("Flutterwave could not confirm this payment");
              modal.close();
              window.location.assign(confirmationUrl);
            } catch (error) {
              verificationInProgress = false;
              toast.error(error.message || "Unable to verify this payment");
            }
          },
          onclose: (incomplete) => {
            if (incomplete) {
              setProcessing(false);
              toast(
                "Payment window closed. If you completed a transfer, wait for confirmation before trying again.",
              );
            }
          },
        });
        if (!modal || typeof modal.close !== "function")
          throw new Error("Flutterwave could not open its payment window");
        setPaymentAttemptStarted(true);
        setInlineCheckoutId(checkout.id);
        return;
      }
      const payment = await fooda.payments.initiate(checkout.id);
      if (payment.redirect_url) {
        window.location.assign(payment.redirect_url);
        return;
      }
      if (payment.success) {
        window.location.assign(
          "/OrderConfirmation?checkout_id=" + encodeURIComponent(checkout.id),
        );
        return;
      }
      throw new Error("Flutterwave did not return a payment redirect");
    } catch (e) {
      if (e.status === 409 && e.message.startsWith("Checkout expired"))
        sessionStorage.removeItem("fooda-checkout-attempt");
      if (
        e.status === 409 &&
        e.message.startsWith("An in-app payment attempt already exists")
      ) {
        setPaymentFlowLocked(true);
        setPaymentAttemptStarted(true);
        if (activeCheckoutId) setInlineCheckoutId(activeCheckoutId);
      }
      toast.error(e.message || "Unable to start payment");
      setProcessing(false);
    }
  };
  const checkInlinePaymentStatus = async () => {
    if (!inlineCheckoutId || processing) return;
    setProcessing(true);
    try {
      const result = await fooda.payments.verifyReturn(inlineCheckoutId);
      if (result.status === "paid") {
        window.location.assign(
          "/OrderConfirmation?checkout_id=" +
            encodeURIComponent(inlineCheckoutId),
        );
        return;
      }
      toast("Flutterwave has not confirmed this payment yet.");
    } catch (error) {
      toast.error(error.message || "Unable to check payment status");
    } finally {
      setProcessing(false);
    }
  };
  const restaurantCount = new Set(cart.map((i) => i.restaurant_id)).size;
  const parts = serverQuote?.parts || [];
  const subtotal =
    parts.reduce((sum, p) => sum + (p.subtotal_minor ?? p.gross_minor), 0) /
    100;
  const deliveryFee = parts.reduce((sum, p) => sum + (p.delivery_fee || 0), 0);
  const valueAddedService = parts.reduce(
    (sum, p) => sum + (p.service_fee || 0),
    0,
  );
  const drinksSubtotal = selectedDrinks.reduce(
    (sum, d) => sum + d.price * d.quantity,
    0,
  );
  const promoDiscount = (serverQuote?.promo_discount_minor || 0) / 100;
  const loyaltyDiscount = (serverQuote?.loyalty_discount_minor || 0) / 100;
  const total = (serverQuote?.amount_minor || 0) / 100;

  const fieldClass =
    "h-12 rounded-xl border-gray-200 bg-white text-[14px] shadow-none focus-visible:ring-1 focus-visible:ring-fooda-gold";
  const labelClass = "block text-[13px] font-medium text-gray-900 mb-1.5";

  if (cart.length === 0) {
    return (
      <ErrorBoundary>
        <div className="min-h-screen bg-white flex items-center justify-center px-6">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_NATIVE }}
            className="text-center"
          >
            <h2 className="text-lg font-semibold text-gray-900 mb-1">
              Your order is empty
            </h2>
            <p className="text-sm text-gray-500 mb-6">
              Add some food before checking out
            </p>
            <Link
              to={createPageUrl("CustomerHome")}
              className="inline-flex h-11 px-6 rounded-xl text-sm font-semibold items-center press f-btn-gold"
            >
              Browse restaurants
            </Link>
          </motion.div>
        </div>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-white pb-32">
        <PageHeader title="Checkout" backTo="CustomerHome" />

        <form
          id="checkout-form"
          onSubmit={handleSubmit}
          className="max-w-lg mx-auto px-4"
        >
          {quoteError && (
            <p role="alert" className="text-red-700 text-sm my-3">
              {quoteError}
            </p>
          )}
          {quoteLoading && (
            <p role="status" className="text-sm text-gray-500">
              Updating your total…
            </p>
          )}
          <h2 className="text-[15px] font-semibold text-gray-900 text-center mt-2 mb-4">
            Delivery details
          </h2>

          <div className="space-y-4">
            <div>
              <label htmlFor="co-name" className={labelClass}>
                Full name
              </label>
              <Input
                id="co-name"
                required
                autoComplete="name"
                value={formData.customer_name}
                onChange={(e) =>
                  setFormData({ ...formData, customer_name: e.target.value })
                }
                className={fieldClass}
              />
            </div>

            <div>
              <label htmlFor="co-email" className={labelClass}>
                Email
              </label>
              <Input
                id="co-email"
                required
                type="email"
                readOnly
                autoComplete="email"
                value={formData.customer_email}
                onChange={(e) =>
                  setFormData({ ...formData, customer_email: e.target.value })
                }
                className={fieldClass}
              />
            </div>

            <div>
              <label htmlFor="co-phone" className={labelClass}>
                Phone number
              </label>
              <Input
                id="co-phone"
                required
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={formData.customer_phone}
                onChange={(e) =>
                  setFormData({ ...formData, customer_phone: e.target.value })
                }
                placeholder="e.g. 08012345678"
                className={fieldClass}
              />
            </div>

            <div>
              <label htmlFor="co-address" className={labelClass}>
                Delivery address
              </label>
              <Input
                id="co-address"
                required
                autoComplete="street-address"
                value={formData.delivery_address}
                onChange={(e) =>
                  setFormData({ ...formData, delivery_address: e.target.value })
                }
                className={fieldClass}
              />
            </div>

            <div>
              <label htmlFor="co-notes" className={labelClass}>
                Special instruction
              </label>
              <Textarea
                id="co-notes"
                value={formData.notes}
                onChange={(e) =>
                  setFormData({ ...formData, notes: e.target.value })
                }
                placeholder="Optional — e.g. no pepper, call when you arrive"
                className="min-h-[96px] rounded-xl border-gray-200 bg-white text-[14px] shadow-none focus-visible:ring-1 focus-visible:ring-fooda-gold"
              />
            </div>

            {/* Promo code */}
            <div>
              <label htmlFor="co-promo" className={labelClass}>
                Promo code
              </label>
              <AnimatePresence mode="wait">
                {appliedPromo ? (
                  <motion.div
                    key="applied"
                    initial={{ opacity: 0, scale: 0.96, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -6 }}
                    transition={{ duration: 0.24, ease: EASE_NATIVE }}
                    className="rounded-xl border p-3 flex items-start justify-between gap-3 f-tint-green f-border-green"
                  >
                    <div className="flex items-start gap-2.5">
                      <Check className="w-5 h-5 mt-0.5 f-text-green" />
                      <div>
                        <p className="font-semibold text-[14px] f-on-gold">
                          {appliedPromo.code}
                        </p>
                        <p className="text-[12px] mt-0.5 f-text-green">
                          {`₦${promoDiscount.toLocaleString()} off`}
                        </p>
                        {appliedPromo.description && (
                          <p className="text-[11px] mt-0.5 f-text-muted">
                            {appliedPromo.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={removePromoCode}
                      aria-label="Remove promo code"
                      className="p-1 f-text-muted"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </motion.div>
                ) : (
                  <motion.div
                    key="input"
                    initial={{ opacity: 0, scale: 0.96, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -6 }}
                    transition={{ duration: 0.24, ease: EASE_NATIVE }}
                  >
                    <div className="flex gap-2.5">
                      <Input
                        id="co-promo"
                        type="text"
                        value={promoCode}
                        onChange={(e) => {
                          setPromoCode(e.target.value.toUpperCase());
                          setPromoError("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            applyPromoCode();
                          }
                        }}
                        className={`${fieldClass} flex-1 uppercase`}
                      />
                      <button
                        type="button"
                        onClick={applyPromoCode}
                        disabled={promoLoading || !promoCode.trim()}
                        className="h-12 px-5 rounded-xl text-[12px] font-semibold uppercase tracking-wide disabled:opacity-60 press f-btn-gold"
                      >
                        {promoLoading ? "..." : "Apply"}
                      </button>
                    </div>
                    {promoError && (
                      <p className="text-[12px] mt-1.5 f-text-red">
                        {promoError}
                      </p>
                    )}
                    {referralRewards
                      .filter(
                        (reward) =>
                          reward.status === "issued" &&
                          reward.coupon_active &&
                          reward.code &&
                          (!reward.valid_until ||
                            Date.parse(reward.valid_until) > Date.now()),
                      )
                      .map((reward) => (
                        <button
                          key={reward.id}
                          type="button"
                          onClick={() => applyPromoCodeValue(reward.code)}
                          className="mt-2 flex w-full items-center justify-between rounded-xl border border-[#F5B700] bg-[#FFF9E6] px-3 py-2 text-left"
                        >
                          <span>
                            <span className="block text-[13px] font-semibold">
                              Use {reward.code}
                            </span>
                            <span className="block text-[11px] text-gray-500">
                              ₦500 off on an eligible subtotal of ₦3,000+
                            </span>
                          </span>
                          <span className="text-[12px] font-semibold">
                            Apply
                          </span>
                        </button>
                      ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Drinks upsell (existing feature) */}
          <div className="mt-6">
            <DrinkUpsell
              onAddDrink={handleAddDrink}
              selectedDrinks={selectedDrinks}
            />
          </div>

          <fieldset className="mt-6 rounded-2xl border p-4 f-border-gold">
            <legend className="px-1 text-[15px] font-semibold text-gray-900">
              Payment method
            </legend>
            <div className="space-y-3">
              <label className="flex items-start gap-3 text-sm text-gray-800">
                <input
                  type="radio"
                  name="payment-flow"
                  value="inline"
                  checked={paymentFlow === "inline"}
                  onChange={() => setPaymentFlow("inline")}
                  disabled={processing || paymentFlowLocked}
                  className="mt-1 accent-amber-600"
                />
                <span>Flutterwave checkout in this app</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-gray-800">
                <input
                  type="radio"
                  name="payment-flow"
                  value="hosted"
                  checked={paymentFlow === "hosted"}
                  onChange={() => setPaymentFlow("hosted")}
                  disabled={processing || paymentFlowLocked}
                  className="mt-1 accent-amber-600"
                />
                <span>Flutterwave hosted checkout page</span>
              </label>
            </div>
            <p className="mt-3 text-xs text-gray-500">
              Available payment options depend on your account. Some bank
              transfer flows may open a banking app.
            </p>
          </fieldset>

          {/* Order summary */}
          <div className="mt-6 rounded-2xl border p-4 f-border-gold">
            <h3 className="text-[15px] font-semibold text-gray-900 mb-3">
              Order summary
            </h3>
            <div className="space-y-2 text-[13px]">
              <div className="flex justify-between">
                <span className="text-gray-700">
                  Subtotal{drinksSubtotal > 0 ? " (incl. drinks)" : ""}
                </span>
                <span className="text-gray-900">
                  ₦{subtotal.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-700">Service charge</span>
                <span className="text-gray-900">
                  ₦{valueAddedService.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-700">
                  Delivery
                  {restaurantCount > 1
                    ? ` (${restaurantCount} restaurants)`
                    : ""}
                </span>
                <span className="text-gray-900">
                  ₦{deliveryFee.toLocaleString()}
                </span>
              </div>
              {deliveryArea && (
                <p
                  className={`text-[12px] -mt-1 ${isFarArea ? "f-text-amber" : "text-gray-500"}`}
                >
                  Delivering to {deliveryArea}
                  {isFarArea &&
                    ` · ₦${deliveryFeePerRestaurant.toLocaleString()} delivery for this location`}
                </p>
              )}
              {loyaltyDiscount > 0 && (
                <div className="flex justify-between">
                  <span className="font-medium f-text-green">
                    {serverQuote?.loyalty_tier} loyalty discount (
                    {serverQuote?.loyalty_discount_percent}%)
                  </span>
                  <span className="font-medium f-text-green">
                    -₦{loyaltyDiscount.toLocaleString()}
                  </span>
                </div>
              )}
              {promoDiscount > 0 && (
                <div className="flex justify-between">
                  <span className="font-medium f-text-green">
                    Promo discount
                  </span>
                  <span className="font-medium f-text-green">
                    -₦{promoDiscount.toLocaleString()}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-1.5 text-[16px]">
                <span className="font-bold text-gray-900">Total</span>
                <motion.span
                  key={total}
                  initial={{ scale: 0.85, opacity: 0.5 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 500, damping: 24 }}
                  className="font-bold text-gray-900 origin-right inline-block"
                >
                  ₦{total.toLocaleString()}
                </motion.span>
              </div>
            </div>
          </div>

          {/* Place order */}
          <div className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-gray-100 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <motion.button
              type={paymentAttemptStarted ? "button" : "submit"}
              onClick={
                paymentAttemptStarted ? checkInlinePaymentStatus : undefined
              }
              whileTap={{ scale: 0.98 }}
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
              disabled={
                processing ||
                (!paymentAttemptStarted &&
                  (quoteLoading || !!quoteError || !serverQuote))
              }
              className="w-full max-w-lg mx-auto h-14 rounded-2xl flex items-center justify-center gap-1 text-[14px] font-semibold uppercase tracking-wide disabled:opacity-70 f-btn-gold"
            >
              {processing ? (
                "Processing..."
              ) : paymentAttemptStarted ? (
                "Check payment status"
              ) : (
                <>
                  Continue to payment · ₦{total.toLocaleString()}{" "}
                  <ChevronRight className="w-4 h-4" />
                </>
              )}
            </motion.button>
          </div>
        </form>
      </div>
    </ErrorBoundary>
  );
}
