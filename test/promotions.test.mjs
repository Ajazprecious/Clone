import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPromoDateActive,
  toApiDateTime,
  toDateTimeLocal,
} from "../web/src/lib/promotions.js";

test("promo form date values are converted to and from API timestamps", () => {
  const input = "2026-11-11T15:30";
  const apiValue = toApiDateTime(input);

  assert.equal(new Date(apiValue).toISOString(), apiValue);
  assert.equal(toDateTimeLocal(apiValue), input);
  assert.equal(toApiDateTime(""), "");
});

test("promos only become active within their configured date range", () => {
  const now = Date.parse("2026-11-11T12:00:00.000Z");

  assert.equal(
    isPromoDateActive(
      { promo_start_date: "2026-11-11T13:00:00.000Z" },
      now,
    ),
    false,
  );
  assert.equal(
    isPromoDateActive(
      { promo_start_date: "2026-11-11T11:00:00.000Z" },
      now,
    ),
    true,
  );
  assert.equal(
    isPromoDateActive(
      { promo_end_date: "2026-11-11T11:00:00.000Z" },
      now,
    ),
    false,
  );
  assert.equal(isPromoDateActive({ promo_end_date: "invalid" }, now), false);
});
