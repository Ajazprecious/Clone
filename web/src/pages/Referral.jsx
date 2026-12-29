import React, { useEffect, useState } from "react";
import { Copy, Gift, Share2, Users } from "lucide-react";
import { toast } from "sonner";
import { fooda } from "@/api/client";
import { PageHeader } from "@/components/fooda/ui";

function formatDate(value) {
  if (!value) return "No expiry";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export default function Referral() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fooda.referrals
      .me()
      .then((result) => active && setData(result))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, []);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(data.share_link);
      toast.success("Referral link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  };

  const share = async () => {
    const text =
      "Join FoodaNaija with my referral link and earn a ₦500 welcome coupon:";
    try {
      if (navigator.share)
        await navigator.share({
          title: "Join FoodaNaija",
          text,
          url: data.share_link,
        });
      else {
        await navigator.clipboard.writeText(data.share_link);
        toast.success("Referral link copied");
      }
    } catch (err) {
      if (err?.name !== "AbortError") toast.error("Could not share the link");
    }
  };

  if (error)
    return (
      <div className="min-h-screen bg-[#F7F7F5]">
        <PageHeader title="Invite & earn" />
        <p className="p-6 text-center text-sm text-red-600">{error}</p>
      </div>
    );

  if (!data)
    return (
      <div className="min-h-screen bg-[#F7F7F5]">
        <PageHeader title="Invite & earn" />
        <div className="p-8 text-center text-sm text-gray-500">Loading...</div>
      </div>
    );

  return (
    <div className="min-h-screen bg-[#F7F7F5] pb-24">
      <PageHeader title="Invite & earn" />
      <main className="max-w-lg mx-auto px-4 py-5 space-y-4">
        <section className="rounded-3xl bg-[#F5B700] p-5 text-gray-900">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Gift className="h-5 w-5" />
            Earn ₦500 milestone coupons
          </div>
          <p className="mt-2 text-sm leading-6">
            Invite friends. A referral counts only after their first successfully
            verified and finalized paid order.
          </p>
          <div className="mt-4 rounded-2xl bg-white/90 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Your referral code
            </p>
            <div className="mt-1 flex items-center justify-between gap-3">
              <span className="text-xl font-bold tracking-wider">
                {data.referral_code}
              </span>
              <button
                type="button"
                onClick={copyCode}
                className="rounded-xl bg-gray-900 p-2 text-white"
                aria-label="Copy referral link"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={share}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gray-900 font-semibold text-white"
          >
            <Share2 className="h-4 w-4" />
            Share invite
          </button>
        </section>

        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <Users className="h-5 w-5 text-[#B45309]" />
            <p className="mt-2 text-2xl font-bold">{data.qualified_count}</p>
            <p className="text-xs text-gray-500">Qualified referrals</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <Users className="h-5 w-5 text-gray-500" />
            <p className="mt-2 text-2xl font-bold">{data.pending_count}</p>
            <p className="text-xs text-gray-500">Pending referrals</p>
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4">
          <h2 className="font-semibold text-gray-900">Milestone progress</h2>
          <div className="mt-4 space-y-3">
            {data.milestones.map((milestone) => (
              <div key={milestone.count}>
                <div className="flex justify-between text-sm">
                  <span>{milestone.count} qualified referrals</span>
                  <span
                    className={
                      milestone.issued ? "text-green-700" : "text-gray-500"
                    }
                  >
                    {milestone.issued ? "Coupon issued" : "₦500 coupon"}
                  </span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-gray-100">
                  <div
                    className="h-2 rounded-full bg-[#F5B700]"
                    style={{
                      width:
                        Math.min(
                          100,
                          (data.milestone_count / milestone.count) * 100,
                        ) + "%",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4">
          <h2 className="font-semibold text-gray-900">Your referral coupons</h2>
          {data.rewards.length === 0 ? (
            <p className="mt-3 text-sm text-gray-500">
              Coupons will appear here after verification or a milestone.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-gray-100">
              {data.rewards.map((reward) => (
                <div key={reward.id} className="py-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {reward.code || "Coupon pending"}
                    </span>
                    <span className="text-sm font-semibold text-[#B45309]">
                      ₦{reward.discount_value || 500}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    {reward.status === "issued"
                      ? `Expires ${formatDate(reward.valid_until)}`
                      : reward.status}
                  </p>
                  {reward.min_order_amount ? (
                    <p className="text-xs text-gray-500">
                      Minimum eligible subtotal ₦
                      {reward.min_order_amount.toLocaleString("en-NG")}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
