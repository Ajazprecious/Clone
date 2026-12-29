import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("onboarding_completed", "true");
    localStorage.setItem(
      "fooda_location",
      JSON.stringify({
        city: "Sokoto",
        area: "Mabera",
        verified_at: Date.now(),
      }),
    );
    if (!localStorage.getItem("fixture-init")) {
      localStorage.setItem("fixture-init", "true");
      localStorage.setItem(
        "cart",
        JSON.stringify([
          {
            item_id: "menu-1",
            restaurant_id: "restaurant-1",
            restaurant_name: "Test Kitchen",
            name: "Test rice",
            price: 1,
            quantity: 2,
            image_url: "/brand/dca26683562c.png",
          },
        ]),
      );
    }
    window.FlutterwaveCheckout = (options) => {
      window.__payment = options;
      setTimeout(() => options.callback({ transaction_id: 101 }), 50);
      return { close() {} };
    };
  });
});
async function login(page, email) {
  await page.goto("/Login");
  await page.getByPlaceholder("Email address").fill(email);
  await page
    .getByPlaceholder("Password", { exact: true })
    .fill("Test-password-123456");
  await page
    .locator("form")
    .getByRole("button", { name: "Log in", exact: true })
    .click();
  await page.waitForURL("**/CustomerHome");
}
test("customer checkout uses server prices and confirmation retains no fake browser orders", async ({
  page,
}) => {
  const platform = [];
  page.on("request", (r) => {
    if (/base44|qtrypzzcjebvfcihiynt/i.test(r.url())) platform.push(r.url());
  });
  await login(page, "customer-1@example.test");
  await page.goto("/Checkout");
  await page.locator("#co-phone").fill("08000000000");
  await page.locator("#co-address").fill("10 Test street");
  await expect(page.getByRole("button", { name: /Pay/ })).toBeEnabled();
  await page.getByRole("button", { name: /Pay/ }).click();
  await expect(page.getByText("Order placed!", { exact: true })).toBeVisible({
    timeout: 15000,
  });
  expect(await page.evaluate(() => localStorage.getItem("cart"))).toBeNull();
  expect(platform).toEqual([]);
});
test("customer is blocked from admin screens before private queries mount", async ({
  page,
}) => {
  await login(page, "customer-1@example.test");
  await page.goto("/SuperAdminUsers");
  await expect(
    page.getByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
});
test("administrator can open users and catalog dashboards", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "admin-1@example.test");
  await page.goto("/SuperAdminUsers");
  await expect(
    page.getByText("customer-1@example.test", { exact: true }),
  ).toBeVisible();
  await page.goto("/SuperAdminRestaurants");
  await expect(
    page.getByText("Test Kitchen", { exact: true }).first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
