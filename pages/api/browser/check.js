// GET /api/browser/check?url=<https URL>
//
// For the in-site browser (pages/browser.js): can this page be shown inside
// a frame on DigitBox? Fetches the page's response headers only (the body is
// never read or passed on, so this is not a proxy) and reports
//   { ok, embeddable, reason, status, finalUrl }
// reason: "frame-blocked" (X-Frame-Options / CSP frame-ancestors), "insecure"
// (plain http, which an https page can't frame), "unreachable", "invalid".
export const config = { runtime: "edge" };

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 6000;

function json(body, status = 200, cacheSeconds = 0) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheSeconds ? "public, max-age=" + cacheSeconds + ", s-maxage=" + cacheSeconds * 4 : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Public web hosts only: no IP addresses, no local or internal names.
export function isPublicUrl(url) {
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== "443" && url.port !== "80") return false;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".")) return false;
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example)$/.test(host);
}

// Does a CSP frame-ancestors source list let `origin` frame the page?
function ancestorsAllow(sources, origin) {
  const host = new URL(origin).hostname;
  return sources.some((source) => {
    const value = source.replace(/^'|'$/g, "").toLowerCase();
    if (value === "*" || value === "https:") return true;
    if (value === "none" || value === "self") return false;
    const pattern = value.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "");
    if (pattern.startsWith("*.")) return host.endsWith(pattern.slice(1));
    return pattern === host;
  });
}

function frameVerdict(headers, origin) {
  const xfo = (headers.get("x-frame-options") || "").toLowerCase();
  if (xfo.includes("deny") || xfo.includes("sameorigin")) return false;
  for (const policy of (headers.get("content-security-policy") || "").split(",")) {
    const directive = policy.split(";").map((part) => part.trim()).find((part) => /^frame-ancestors\b/i.test(part));
    if (directive && !ancestorsAllow(directive.split(/\s+/).slice(1), origin)) return false;
  }
  return true;
}

export default async function handler(request) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const requestUrl = new URL(request.url);
  const origin = requestUrl.origin;
  let target;
  try {
    target = new URL(requestUrl.searchParams.get("url") || "");
  } catch {
    return json({ ok: false, embeddable: false, reason: "invalid" }, 400);
  }
  if (!isPublicUrl(target)) return json({ ok: false, embeddable: false, reason: "invalid" }, 400);
  if (target.protocol === "http:") return json({ ok: true, embeddable: false, reason: "insecure", finalUrl: target.href }, 200, 3600);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let current = target;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetch(current.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { Accept: "text/html,*/*;q=0.8", "User-Agent": "Mozilla/5.0 (compatible; DigitBox-FrameCheck/1.0)" },
      });
      if (response.body) response.body.cancel().catch(() => {});
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        const next = new URL(location, current);
        if (!isPublicUrl(next)) return json({ ok: false, embeddable: false, reason: "invalid" }, 200, 600);
        if (next.protocol === "http:") return json({ ok: true, embeddable: false, reason: "insecure", finalUrl: next.href }, 200, 3600);
        current = next;
        continue;
      }
      const embeddable = frameVerdict(response.headers, origin);
      return json(
        { ok: true, embeddable, reason: embeddable ? "" : "frame-blocked", status: response.status, finalUrl: current.href },
        200,
        3600
      );
    }
    return json({ ok: false, embeddable: false, reason: "unreachable" }, 200, 300);
  } catch {
    return json({ ok: false, embeddable: true, reason: "unreachable" }, 200, 60);
  } finally {
    clearTimeout(timer);
  }
}
