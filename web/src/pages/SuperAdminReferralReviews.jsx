import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { fooda } from "@/api/client";

const initialForm = {
  decision: "retain",
  rationale: "",
  coupon_disposition: "retained",
  reward_ids: "",
  milestone_count_adjusted: false,
  future_issuance_resumed: true,
};

export default function SuperAdminReferralReviews() {
  const [user, setUser] = useState(null);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(initialForm);
  const queryClient = useQueryClient();

  useEffect(() => {
    fooda.auth
      .me()
      .then((value) => {
        if (value?.role !== "admin") {
          window.location.assign("/Home");
          return;
        }
        setUser(value);
      })
      .catch(() => fooda.auth.redirectToLogin(window.location.href));
  }, []);

  const { data: reviews = [], isLoading } = useQuery({
    queryKey: ["referral-reviews"],
    queryFn: () => fooda.admin.referralReviews(),
    enabled: !!user,
  });

  const mutation = useMutation({
    mutationFn: (body) =>
      fooda.admin.reviewReferral(selected.referral_id, {
        ...body,
        idempotency_key: crypto.randomUUID(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["referral-reviews"] });
      setSelected(null);
      setForm(initialForm);
      toast.success("Referral review decision recorded");
    },
    onError: (error) => toast.error(error.message),
  });

  const submit = (event) => {
    event.preventDefault();
    mutation.mutate({
      case_id: selected.id,
      decision: form.decision,
      rationale: form.rationale,
      coupon_disposition: form.coupon_disposition,
      reward_ids: form.reward_ids
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      milestone_count_adjusted: form.milestone_count_adjusted,
      future_issuance_resumed: form.future_issuance_resumed,
    });
  };

  if (!user || isLoading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />
      </div>
    );

  return (
    <div className="min-h-screen bg-gray-50 p-5 lg:p-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <AlertTriangle className="h-6 w-6 text-orange-500" />
            Referral reviews
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Decide qualification, coupon disposition and future milestone
            issuance.
          </p>
        </div>

        {reviews.length === 0 ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
            No referral reviews are awaiting a decision.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {reviews.map((review) => (
              <article
                key={review.id}
                className="rounded-2xl border border-gray-200 bg-white p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                      Review case
                    </p>
                    <p className="mt-1 font-mono text-sm">{review.id}</p>
                  </div>
                  <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-700">
                    Open
                  </span>
                </div>
                <dl className="mt-4 space-y-2 text-sm">
                  <div>
                    <dt className="text-gray-500">Referral</dt>
                    <dd className="font-mono">{review.referral_id}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Checkout</dt>
                    <dd className="font-mono">{review.checkout_id}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Payment verification</dt>
                    <dd>
                      {review.payment_verified_at
                        ? `Verified ${new Date(review.payment_verified_at).toLocaleString()}`
                        : `Checkout ${review.checkout_status}`}
                    </dd>
                    {review.provider_transaction_id && (
                      <dd className="font-mono text-xs">
                        Provider transaction {review.provider_transaction_id}
                      </dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-gray-500">Reason</dt>
                    <dd>{review.reason}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Evidence</dt>
                    <dd className="break-all font-mono text-xs">
                      {JSON.stringify(review.evidence)}
                    </dd>
                  </div>
                  {review.rewards?.length > 0 && (
                    <div>
                      <dt className="text-gray-500">Rewards and redemption</dt>
                      <dd className="mt-1 space-y-1">
                        {review.rewards.map((reward) => (
                          <span
                            key={reward.id}
                            className="block rounded-lg bg-gray-50 px-2 py-1 font-mono text-xs"
                          >
                            {reward.id}: {reward.status}; code{" "}
                            {reward.code || "pending"}; usage{" "}
                            {reward.coupon_usage || "0"}
                          </span>
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
                <button
                  type="button"
                  onClick={() => setSelected(review)}
                  className="mt-4 h-10 w-full rounded-xl bg-gray-900 text-sm font-semibold text-white"
                >
                  Record decision
                </button>
              </article>
            ))}
          </div>
        )}

        {selected && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
            <form
              onSubmit={submit}
              className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl"
            >
              <h2 className="text-lg font-bold">Decision for {selected.id}</h2>
              <label className="mt-4 block text-sm font-medium">
                Qualification
                <select
                  value={form.decision}
                  onChange={(event) =>
                    setForm({ ...form, decision: event.target.value })
                  }
                  className="mt-1 h-11 w-full rounded-xl border border-gray-300 px-3"
                >
                  <option value="retain">Retain qualification</option>
                  <option value="reverse">Reverse qualification</option>
                </select>
              </label>
              <label className="mt-3 block text-sm font-medium">
                Written rationale
                <textarea
                  required
                  minLength={3}
                  value={form.rationale}
                  onChange={(event) =>
                    setForm({ ...form, rationale: event.target.value })
                  }
                  className="mt-1 min-h-24 w-full rounded-xl border border-gray-300 p-3"
                />
              </label>
              <label className="mt-3 block text-sm font-medium">
                Coupon disposition
                <select
                  value={form.coupon_disposition}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      coupon_disposition: event.target.value,
                    })
                  }
                  className="mt-1 h-11 w-full rounded-xl border border-gray-300 px-3"
                >
                  <option value="retained">Retain coupons</option>
                  <option value="revoked">Revoke unused coupons</option>
                  <option value="unable_to_revoke">
                    Record unable to revoke
                  </option>
                </select>
              </label>
              <label className="mt-3 block text-sm font-medium">
                Affected reward IDs (comma separated)
                <input
                  value={form.reward_ids}
                  onChange={(event) =>
                    setForm({ ...form, reward_ids: event.target.value })
                  }
                  className="mt-1 h-11 w-full rounded-xl border border-gray-300 px-3"
                />
              </label>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.milestone_count_adjusted}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      milestone_count_adjusted: event.target.checked,
                    })
                  }
                />
                Adjust milestone count
              </label>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.future_issuance_resumed}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      future_issuance_resumed: event.target.checked,
                    })
                  }
                />
                Resume future reward issuance
              </label>
              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="h-11 flex-1 rounded-xl border border-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mutation.isPending}
                  className="h-11 flex-1 rounded-xl bg-gray-900 font-semibold text-white disabled:opacity-60"
                >
                  {mutation.isPending ? "Recording..." : "Record decision"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
