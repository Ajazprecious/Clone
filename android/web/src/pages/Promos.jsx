import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Clock3,
  Gift,
  Loader2,
  MapPin,
  ShoppingCart,
  Tag,
  TicketPercent,
} from "lucide-react";
import { toast } from "sonner";
import { fooda } from "@/api/client";
import BottomNav from "@/components/customer/BottomNav";
import { EmptyState, PageHeader } from "@/components/fooda/ui";
import { isRestaurantOpen } from "@/utils/restaurantHours";
import { addPromoItemToCart } from "@/lib/promoCart";
import { isPromoDateActive } from "@/lib/promotions";

const money = (value) => `₦${Number(value || 0).toLocaleString()}`;

function isCurrent(date) {
  return !date || Date.parse(date) >= Date.now();
}

function getDiscountPercent(item) {
  const price = Number(item.price);
  const oldPrice = Number(item.slashed_price);
  if (!price || oldPrice <= price) return null;
  return Math.round((1 - price / oldPrice) * 100);
}

export default function Promos() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ["customer-promotions"],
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
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    fooda.auth.me().then(setUser).catch(() => setUser(null));
  }, []);

  const promotions = useMemo(() => {
    if (!data) return [];
    const restaurants = new Map(data.restaurants.map((item) => [item.id, item]));
    const menuItems = new Map(data.menuItems.map((item) => [item.id, item]));
    const promotedItemIds = new Set();
    const offers = [];

    data.banners
      .filter((banner) => isCurrent(banner.expires_at))
      .forEach((banner) => {
        const item = menuItems.get(banner.menu_item_id);
        const restaurant = restaurants.get(item?.restaurant_id);
        if (
          !item ||
          !restaurant ||
          (banner.restaurant_id && banner.restaurant_id !== item.restaurant_id)
        )
          return;
        promotedItemIds.add(item.id);
        offers.push({
          id: `banner-${banner.id}`,
          kind: "item",
          title: banner.title || "Special offer",
          subtitle: banner.subtitle || banner.description || "",
          item,
          restaurant,
          badge: banner.badge_text || "Featured offer",
          image: banner.menu_item_image || item.images?.[0] || item.image_url,
        });
      });

    data.menuItems
      .filter(
        (item) =>
          item.is_promo &&
          isPromoDateActive(item) &&
          !promotedItemIds.has(item.id),
      )
      .forEach((item) => {
        const restaurant = restaurants.get(item.restaurant_id);
        if (!restaurant) return;
        offers.push({
          id: `item-${item.id}`,
          kind: "item",
          title: item.name,
          subtitle: item.description || "",
          item,
          restaurant,
          badge: getDiscountPercent(item)
            ? `${getDiscountPercent(item)}% off`
            : "Restaurant deal",
          image: item.images?.[0] || item.image_url,
        });
      });

    data.promoCodes.forEach((promo) => {
      offers.push({
        id: `code-${promo.id}`,
        kind: "code",
        promo,
        title: promo.description || "Save on your order",
        subtitle:
          promo.discount_type === "free_delivery" || promo.is_free_delivery
            ? "Free delivery"
            : promo.discount_type === "percentage"
              ? `${Number(promo.discount_value)}% off your order`
              : `${money(promo.discount_value)} off your order`,
        badge: promo.code,
      });
    });

    return offers;
  }, [data]);

  const acceptItemOffer = (offer) => {
    if (!user) {
      fooda.auth.redirectToLogin("/Promos");
      return;
    }
    if (!isRestaurantOpen(offer.restaurant)) {
      toast.error(`${offer.restaurant.name} is currently closed`);
      return;
    }
    try {
      addPromoItemToCart(offer.item, offer.restaurant);
      toast.success(`${offer.item.name} added to your cart`);
      navigate("/Cart");
    } catch (addError) {
      toast.error(addError.message || "Could not add this offer to your cart");
    }
  };

  const acceptCode = (promo) => {
    try {
      localStorage.setItem("fooda-promo-code", promo.code);
      toast.success(
        `Code ${promo.code} saved. It will be applied at checkout.`,
      );
      const cart = JSON.parse(localStorage.getItem("cart") || "[]");
      navigate(Array.isArray(cart) && cart.length ? "/Cart" : "/CustomerHome");
    } catch (acceptError) {
      toast.error(acceptError.message || "Could not save this promo code");
    }
  };

  return (
    <div className="fooda-promos-page min-h-screen pb-24">
      <PageHeader title="Promos" backTo="CustomerHome" />
      <main className="mx-auto max-w-lg px-4 pt-3">
        <div className="mb-5">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-foreground">
            Offers picked for you
          </h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-muted-foreground">
            Add a restaurant deal straight to your cart, or save a promo code
            for checkout.
          </p>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-24" role="status">
            <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
          </div>
        ) : isError ? (
          <div className="rounded-2xl border border-red-100 bg-white p-5 text-center dark:border-red-900 dark:bg-card">
            <p className="text-sm text-red-700 dark:text-red-300">
              {error?.message || "Promotions could not be loaded."}
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="mt-4 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-semibold text-gray-900 disabled:opacity-60"
            >
              {isFetching ? "Trying again…" : "Try again"}
            </button>
          </div>
        ) : promotions.length === 0 ? (
          <EmptyState
            icon={Gift}
            title="No active promos right now"
            message="Check back soon for restaurant offers and discounts."
            actionLabel="Browse restaurants"
            actionTo="CustomerHome"
          />
        ) : (
          <div className="space-y-4">
            {promotions.map((offer) =>
              offer.kind === "code" ? (
                <article
                  key={offer.id}
                  className="overflow-hidden rounded-2xl border border-amber-100 bg-white shadow-sm dark:border-border dark:bg-card"
                >
                  <div className="flex items-start gap-3 p-4">
                    <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                      <TicketPercent className="h-6 w-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                        {offer.badge}
                      </span>
                      <h3 className="mt-2 font-semibold text-gray-900 dark:text-card-foreground">
                        {offer.title}
                      </h3>
                      <p className="mt-1 text-sm text-gray-600 dark:text-muted-foreground">
                        {offer.subtitle}
                      </p>
                      {offer.promo.min_order_amount > 0 && (
                        <p className="mt-1 text-xs text-gray-500 dark:text-muted-foreground">
                          Minimum order {money(offer.promo.min_order_amount)}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="border-t border-gray-100 px-4 py-3 dark:border-border">
                    <button
                      type="button"
                      onClick={() => acceptCode(offer.promo)}
                      className="w-full rounded-xl bg-amber-400 py-3 text-sm font-semibold text-gray-900 active:scale-[0.99]"
                    >
                      Save code for checkout
                    </button>
                  </div>
                </article>
              ) : (
                <article
                  key={offer.id}
                  className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm dark:border-border dark:bg-card"
                >
                  {offer.image ? (
                    <img
                      src={offer.image}
                      alt={offer.item.name}
                      loading="lazy"
                      className="h-44 w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-36 items-center justify-center bg-amber-50 text-amber-600 dark:bg-amber-300/10 dark:text-amber-300">
                      <Tag className="h-10 w-10" />
                    </div>
                  )}
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                        {offer.badge}
                      </span>
                      {!isRestaurantOpen(offer.restaurant) && (
                        <span className="text-xs font-medium text-gray-500 dark:text-muted-foreground">
                          Currently closed
                        </span>
                      )}
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-gray-900 dark:text-card-foreground">
                      {offer.title}
                    </h3>
                    {offer.subtitle && (
                      <p className="mt-1 line-clamp-2 text-sm text-gray-500 dark:text-muted-foreground">
                        {offer.subtitle}
                      </p>
                    )}
                    <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-muted-foreground">
                      <MapPin className="h-4 w-4 text-gray-400 dark:text-muted-foreground" />
                      {offer.restaurant.name}
                    </p>
                    <div className="mt-3 flex items-end justify-between gap-3">
                      <div>
                        <span className="text-lg font-bold text-amber-700 dark:text-amber-300">
                          {money(offer.item.price)}
                        </span>
                        {Number(offer.item.slashed_price) >
                          Number(offer.item.price) && (
                          <span className="ml-2 text-sm text-gray-400 line-through dark:text-muted-foreground">
                            {money(offer.item.slashed_price)}
                          </span>
                        )}
                        {offer.item.promo_end_date && (
                          <p className="mt-1 flex items-center gap-1 text-xs text-gray-500 dark:text-muted-foreground">
                            <Clock3 className="h-3.5 w-3.5" />
                            Offer ends{" "}
                            {new Date(
                              offer.item.promo_end_date,
                            ).toLocaleDateString()}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => acceptItemOffer(offer)}
                        disabled={!isRestaurantOpen(offer.restaurant)}
                        className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm font-semibold text-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <ShoppingCart className="h-4 w-4" />
                        Add to cart
                      </button>
                    </div>
                  </div>
                </article>
              ),
            )}
          </div>
        )}
      </main>
      <BottomNav user={user} />
    </div>
  );
}
