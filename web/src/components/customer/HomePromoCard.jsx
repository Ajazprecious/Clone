import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Gift, Tag } from "lucide-react";
import { fooda } from "@/api/client";
import { isPromoDateActive } from "@/lib/promotions";

const money = (value) => `₦${Number(value || 0).toLocaleString()}`;

function isUsableCode(code, now) {
  const startsAt = code.valid_from ? Date.parse(code.valid_from) : null;
  const endsAt = code.valid_until ? Date.parse(code.valid_until) : null;
  return (
    code?.is_active &&
    code.code &&
    !code.is_personalised &&
    !code.assigned_user_email &&
    (startsAt === null || (Number.isFinite(startsAt) && startsAt <= now)) &&
    (endsAt === null || (Number.isFinite(endsAt) && endsAt >= now)) &&
    !(code.max_usage > 0 && (code.current_usage || 0) >= code.max_usage)
  );
}

function codeHeadline(code) {
  if (code.discount_type === "free_delivery" || code.is_free_delivery)
    return "Free delivery on your order";
  if (code.discount_type === "percentage")
    return `${code.discount_value}% off your order`;
  return `${money(code.discount_value)} off your order`;
}

export default function HomePromoCard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["home-promo-advertisements"],
    queryFn: async () => {
      const [restaurants, menuItems, banners, promoCodes] = await Promise.all([
        fooda.entities.Restaurant.filter({ is_approved: true }),
        fooda.entities.MenuItem.filter({ is_available: true }),
        fooda.entities.PromoBanner.filter({ is_active: true }),
        fooda.promos.public(),
      ]);
      return { restaurants, menuItems, banners, promoCodes };
    },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const offers = useMemo(() => {
    if (!data) return [];
    const now = Date.now();
    const restaurants = new Map(
      data.restaurants.map((restaurant) => [restaurant.id, restaurant]),
    );
    const menuItems = new Map(data.menuItems.map((item) => [item.id, item]));
    const advertisedItems = new Set();
    const result = [];

    data.banners
      .filter((banner) => {
        const expiry = banner.expires_at ? Date.parse(banner.expires_at) : null;
        return expiry === null || (Number.isFinite(expiry) && expiry >= now);
      })
      .forEach((banner) => {
        const item = menuItems.get(banner.menu_item_id);
        const restaurant = restaurants.get(item?.restaurant_id);
        if (!item || !restaurant || !restaurant.is_approved) return;
        if (banner.restaurant_id && banner.restaurant_id !== restaurant.id)
          return;
        advertisedItems.add(item.id);
        result.push({
          id: `banner-${banner.id}`,
          title: banner.title || item.name,
          description: banner.subtitle || banner.description || item.name,
          badge: banner.badge_text || "Featured deal",
          item,
          restaurant,
        });
      });

    data.menuItems
      .filter(
        (item) =>
          item.is_promo &&
          isPromoDateActive(item, now) &&
          !advertisedItems.has(item.id),
      )
      .forEach((item) => {
        const restaurant = restaurants.get(item.restaurant_id);
        if (!restaurant?.is_approved) return;
        result.push({
          id: `item-${item.id}`,
          title: item.name,
          description: item.description || "A special deal from this restaurant",
          badge: "Restaurant deal",
          item,
          restaurant,
        });
      });

    data.promoCodes
      .filter((code) => isUsableCode(code, now))
      .forEach((code) => {
        result.push({
          id: `code-${code.id}`,
          title: codeHeadline(code),
          description:
            code.description || `Use code ${code.code} at checkout.`,
          badge: code.code,
          code,
        });
      });

    return result;
  }, [data]);

  if (isLoading || (!isError && offers.length === 0)) return null;

  return (
    <section
      aria-label="Current promotions"
      className="mb-5 overflow-hidden rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-4 shadow-sm dark:border-border dark:from-neutral-900 dark:via-neutral-900 dark:to-neutral-800"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
            <Gift className="h-5 w-5" />
            <h2 className="text-base font-bold text-gray-900 dark:text-foreground">
              Today’s offers
            </h2>
          </div>
          <p className="mt-1 text-xs text-gray-600 dark:text-muted-foreground">
            Discover deals from FoodaNaija restaurants
          </p>
        </div>
        {!isError && (
          <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-300/15 dark:text-amber-200">
            {offers.length} {offers.length === 1 ? "offer" : "offers"}
          </span>
        )}
      </div>

      {isError ? (
        <p className="rounded-2xl bg-white/80 p-3 text-sm text-gray-600 dark:bg-black/20 dark:text-muted-foreground">
          Offers are temporarily unavailable. Please check again soon.
        </p>
      ) : (
        <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1">
          {offers.map((offer) => (
            <Link
              key={offer.id}
              to="/Promos"
              className="flex min-w-[min(82vw,22rem)] snap-start items-center gap-3 rounded-2xl border border-amber-100 bg-white/90 p-3 transition hover:border-amber-300 hover:shadow-md dark:border-border dark:bg-card dark:hover:border-amber-500/60"
            >
              {offer.item?.images?.[0] || offer.item?.image_url ? (
                <img
                  src={offer.item.images?.[0] || offer.item.image_url}
                  alt=""
                  className="h-16 w-16 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-300/15 dark:text-amber-200">
                  {offer.item ? (
                    <Gift className="h-7 w-7" />
                  ) : (
                    <Tag className="h-7 w-7" />
                  )}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <span className="inline-flex max-w-full truncate rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900 dark:bg-amber-300/15 dark:text-amber-200">
                  {offer.badge}
                </span>
                <p className="mt-1 truncate text-sm font-bold text-gray-900 dark:text-card-foreground">
                  {offer.title}
                </p>
                <p className="truncate text-xs text-gray-600 dark:text-muted-foreground">
                  {offer.restaurant?.name || offer.description}
                </p>
                {offer.item && (
                  <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {money(offer.item.price)}
                    {Number(offer.item.slashed_price) >
                      Number(offer.item.price) && (
                      <span className="ml-1.5 text-xs font-normal text-gray-500 line-through dark:text-muted-foreground">
                        {money(offer.item.slashed_price)}
                      </span>
                    )}
                  </p>
                )}
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            </Link>
          ))}
        </div>
      )}

      {!isError && offers.length > 1 && (
        <p className="mt-2 text-center text-[11px] text-gray-500 dark:text-muted-foreground">
          Swipe to explore offers
        </p>
      )}
    </section>
  );
}
