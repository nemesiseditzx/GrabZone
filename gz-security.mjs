/*!
 * GrabZone security layer.
 *
 * The audit found no security headers at all, plain HTTP serving the full site, and
 * unlimited login attempts on /api/admin-auth and /api/vendor-auth. This module adds:
 *
 *   - baseline response headers (HSTS, nosniff, referrer policy, permissions policy,
 *     frame protection and a CSP that still permits the inline scripts this site uses)
 *   - a 301 from http:// to https:// for the production hosts
 *   - a D1-backed fixed-window rate limit on the password endpoints
 *
 * The limiter fails OPEN: if D1 hiccups, a login is never blocked by it.
 */

export const RATE_LIMIT_PATHS = new Set(["/api/admin-auth", "/api/vendor-auth"]);
const WINDOW_SECONDS = 60;
const MAX_ATTEMPTS = 10;
const TABLE = "api_rate_limits";

const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.clerk.accounts.dev https://*.clerk.com https://www.googletagmanager.com https://www.google-analytics.com https://connect.facebook.net https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com https://fonts.googleapis.com",
  "connect-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://*.protect.clerk.com:* https://www.google-analytics.com https://region1.google-analytics.com https://connect.facebook.net https://www.facebook.com https://cloudflareinsights.com",
  "worker-src 'self' blob:",
  "frame-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://www.facebook.com",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");

/** Headers every response should carry. */
export function gzSecure(res) {
  if (!res || !res.headers) return res;
  const h = new Headers(res.headers);
  if (!h.has("Strict-Transport-Security")) {
    h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "SAMEORIGIN");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("Permissions-Policy", "geolocation=(), microphone=(), camera=(), payment=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  // Do not clobber an explicit CSP set by a handler (none do today).
  if (!h.has("Content-Security-Policy")) h.set("Content-Security-Policy", CSP);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

/** Plain HTTP on the production hosts must become HTTPS before anything else runs. */
export function gzHttpsRedirect(url) {
  if (!url || url.protocol !== "http:") return null;
  const host = String(url.hostname || "").toLowerCase();
  if (host !== "grabzone.tech" && host !== "www.grabzone.tech") return null;
  const target = new URL(url.toString());
  target.protocol = "https:";
  target.port = "";
  return new Response(null, {
    status: 301,
    headers: {
      Location: target.toString(),
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Fixed-window limiter for password endpoints. Returns a 429 Response when the caller
 * has spent its budget, otherwise null. Anonymous, read-only, and preflight traffic is
 * never counted.
 */
export async function gzRateLimit(req, env) {
  try {
    if (!req || req.method !== "POST") return null;
    const path = new URL(req.url).pathname;
    if (!RATE_LIMIT_PATHS.has(path)) return null;
    if (!env || !env.DB) return null;

    const ip = req.headers.get("CF-Connecting-IP") || req.headers.get("X-Forwarded-For") || "unknown";
    const key = path + "|" + String(ip).split(",")[0].trim();
    const nowSec = Math.floor(Date.now() / 1000);

    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS ${TABLE}(key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL)`
    ).run().catch(() => {});

    const row = await env.DB
      .prepare(`SELECT window_start,count FROM ${TABLE} WHERE key=?`)
      .bind(key)
      .first()
      .catch(() => null);

    const fresh = !row || nowSec - Number(row.window_start || 0) >= WINDOW_SECONDS;
    const count = fresh ? 1 : Number(row.count || 0) + 1;

    await env.DB.prepare(
      `INSERT INTO ${TABLE}(key,window_start,count) VALUES(?,?,?)
       ON CONFLICT(key) DO UPDATE SET window_start=excluded.window_start,count=excluded.count`
    ).bind(key, fresh ? nowSec : Number(row.window_start || nowSec), count).run().catch(() => {});

    if (count > MAX_ATTEMPTS) {
      const retry = Math.max(1, WINDOW_SECONDS - (nowSec - Number(row.window_start || nowSec)));
      return json429(retry);
    }
    return null;
  } catch (err) {
    console.warn("Rate limit skipped:", err && err.message);
    return null;
  }
}

function json429(retryAfter) {
  return new Response(JSON.stringify({ error: "Too many attempts. Please wait a minute and try again." }), {
    status: 429,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Retry-After": String(retryAfter),
      "Cache-Control": "no-store",
    },
  });
}
