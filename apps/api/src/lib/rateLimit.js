import { AppError } from "./errors.js";

/**
 * In-memory limits (single API process). For several API instances, move these counters to Redis.
 */

/** Fixed-window request limiter per client IP. */
export function rateLimit({ windowMs = 60_000, max = 600, message = "Too many requests — slow down and try again shortly" } = {}) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset <= now) { h = { count: 0, reset: now + windowMs }; hits.set(key, h); }
    h.count++;
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - h.count)));
    if (h.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((h.reset - now) / 1000)));
      return next(new AppError(429, "RATE_LIMITED", message));
    }
    next();
  };
}

/**
 * Login brute-force guard: after MAX_FAILS wrong passwords for an email (or from an IP),
 * further attempts are refused for LOCK_MS.
 */
const MAX_FAILS = 5;
const IP_MAX_FAILS = 25;
const LOCK_MS = 15 * 60_000;
const fails = new Map();

function entry(key) {
  const now = Date.now();
  let e = fails.get(key);
  if (!e || (e.lockedUntil && e.lockedUntil <= now) || e.first + LOCK_MS <= now) {
    e = { count: 0, first: now, lockedUntil: 0 };
    fails.set(key, e);
  }
  return e;
}

export function assertLoginAllowed(email, ip) {
  for (const key of [`e:${email.toLowerCase()}`, `i:${ip}`]) {
    const e = entry(key);
    if (e.lockedUntil > Date.now()) {
      const mins = Math.ceil((e.lockedUntil - Date.now()) / 60_000);
      throw new AppError(429, "LOCKED", `Too many failed sign-in attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
    }
  }
}

export function recordLoginFailure(email, ip) {
  const pairs = [[`e:${email.toLowerCase()}`, MAX_FAILS], [`i:${ip}`, IP_MAX_FAILS]];
  let left = Infinity;
  for (const [key, max] of pairs) {
    const e = entry(key);
    e.count++;
    if (e.count >= max) e.lockedUntil = Date.now() + LOCK_MS;
    left = Math.min(left, max - e.count);
  }
  return Math.max(0, left);
}

export function clearLoginFailures(email) {
  fails.delete(`e:${email.toLowerCase()}`);
}

/** Password policy for new passwords: 8+ chars with a letter and a number, not a common password. */
const COMMON = new Set(["password", "password1", "password123", "12345678", "123456789", "1234567890", "qwerty123", "admin123", "welcome1", "iloveyou1", "abc12345"]);
export function passwordProblem(pw, { email, name } = {}) {
  if (typeof pw !== "string" || pw.length < 8) return "Password must be at least 8 characters";
  if (pw.length > 128) return "Password is too long";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Password must contain at least one letter and one number";
  if (COMMON.has(pw.toLowerCase())) return "That password is too common — choose another";
  const local = (email || "").split("@")[0].toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return "Password must not contain your email name";
  const first = (name || "").trim().split(/\s+/)[0].toLowerCase();
  if (first.length >= 4 && pw.toLowerCase().includes(first)) return "Password must not contain your name";
  return null;
}
