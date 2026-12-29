import { database } from "../api/test/helpers.js";
import { createApp } from "../api/src/app.js";
import { passwordHash } from "../api/src/auth.js";
import { put } from "../api/src/entities.js";
const db = await database();
const pass = await passwordHash("Test-password-123456");
for (const [id, role] of [
  ["customer-1", "customer"],
  ["owner-1", "restaurant"],
  ["admin-1", "admin"],
  ["rider-1", "rider"],
])
  await db.query(
    "INSERT INTO users(id,email,password_hash,role,verified,full_name,phone) VALUES($1,$2,$3,$4,true,$5,$6)",
    [id, id + "@example.test", pass, role, id, "08000000000"],
  );
await put(db, "Restaurant", {
  id: "restaurant-1",
  name: "Test Kitchen",
  owner_name: "Owner",
  owner_email: "owner-1@example.test",
  is_approved: true,
  is_open: true,
  city: "Sokoto",
  address: "Test street",
  logo_url: "/brand/dca26683562c.png",
});
await put(db, "MenuCategory", {
  id: "category-1",
  restaurant_id: "restaurant-1",
  name: "Rice",
  is_active: true,
});
await put(db, "MenuItem", {
  id: "menu-1",
  restaurant_id: "restaurant-1",
  category_id: "category-1",
  name: "Test rice",
  price: 1200,
  images: ["/brand/dca26683562c.png"],
  is_available: true,
  is_popular: true,
});
await put(db, "Rider", {
  id: "rider-profile",
  email: "rider-1@example.test",
  full_name: "Test rider",
  phone: "08000000000",
  is_active: true,
  is_available: true,
});
const config = {
  FLUTTERWAVE_PUBLIC_KEY: "test-only",
  FRONTEND_URL: "http://127.0.0.1:8899",
  CORS_ORIGINS: "http://127.0.0.1:8899",
};
const provider = {
  verify: async (id) => {
    const c = (
      await db.query("SELECT * FROM checkouts ORDER BY created_at DESC LIMIT 1")
    ).rows[0];
    const u = (
      await db.query("SELECT email FROM users WHERE id=$1", [c.user_id])
    ).rows[0];
    return {
      id: Number(id),
      tx_ref: c.tx_ref,
      status: "successful",
      currency: c.currency,
      amount: Number(c.amount_minor) / 100,
      customer: { email: u.email },
    };
  },
};
const app = createApp({ db, config, provider });
const server = app.listen(8899, "127.0.0.1");
process.on("SIGTERM", () =>
  server.close(async () => {
    await db.end();
    process.exit(0);
  }),
);
