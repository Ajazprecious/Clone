import { syncAbandonedCart } from "@/lib/trackAbandonedCart";

export function addPromoItemToCart(item, restaurant) {
  if (!item?.id || !restaurant?.id) {
    throw new Error("This promotion is missing its menu item or restaurant.");
  }

  let cart;
  try {
    const stored = JSON.parse(localStorage.getItem("cart") || "[]");
    cart = Array.isArray(stored) ? stored : [];
  } catch {
    cart = [];
  }

  const existing = cart.find((entry) => entry.item_id === item.id);
  const nextCart = existing
    ? cart.map((entry) =>
        entry.item_id === item.id
          ? { ...entry, quantity: (Number(entry.quantity) || 0) + 1 }
          : entry,
      )
    : [
        ...cart,
        {
          item_id: item.id,
          name: item.name,
          price: Number(item.price) || 0,
          quantity: 1,
          image_url: item.images?.[0] || item.image_url || "",
          restaurant_id: restaurant.id,
          restaurant_name: restaurant.name,
        },
      ];

  localStorage.setItem("cart", JSON.stringify(nextCart));
  window.dispatchEvent(new Event("cartUpdated"));
  void syncAbandonedCart(nextCart);
  return nextCart;
}
