export function toDateTimeLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export function toApiDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Enter a valid promo date and time.");
  }
  return date.toISOString();
}

export function isPromoDateActive(promo, now = Date.now()) {
  const startsAt = promo.promo_start_date
    ? Date.parse(promo.promo_start_date)
    : null;
  const endsAt = promo.promo_end_date
    ? Date.parse(promo.promo_end_date)
    : null;

  return (
    (startsAt === null || (Number.isFinite(startsAt) && startsAt <= now)) &&
    (endsAt === null || (Number.isFinite(endsAt) && endsAt >= now))
  );
}
