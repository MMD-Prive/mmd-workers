export const TRAVEL_ORIGIN_TTL_MS = 2 * 60 * 60_000;
const MAX_ACCURACY_M = 1000;

/** Accepts one device GPS fix inside Thailand; typed places and vague fixes are refused. */
export function parseTravelOrigin(body) {
  const keys = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
  const { latitude, longitude, accuracy } = body || {};
  if (keys.some((key) => !["latitude", "longitude", "accuracy"].includes(key))
    || ![latitude, longitude, accuracy].every((n) => typeof n === "number" && Number.isFinite(n))
    || latitude < 5.5 || latitude > 20.6 || longitude < 97.3 || longitude > 105.7 || accuracy < 0) throw originError(400, "TRAVEL_LOCATION_INVALID");
  if (accuracy > MAX_ACCURACY_M) throw originError(409, "TRAVEL_LOCATION_INACCURATE");
  return { latitude, longitude };
}

function originError(status, code) { return Object.assign(new Error(code), { status, code }); }
