// Aerospace vs Quasoria vote, stored in the `deepforge` R2 bucket.
//
// Each browser gets a random voter id in an HttpOnly cookie. Its vote is one
// object, war/voters/<id>, with the choice in its custom metadata, so a voter
// can change their mind and the totals can always be recounted from the
// bucket. The running totals live in war/tally.json and are updated with an
// ETag-conditional write, so two votes landing at once never overwrite each
// other. Visitors' IP addresses are never stored: a salted daily hash caps how
// many new voters one address can add in a day.

export const CHOICES = ["aerospace", "quasoria"];
export const TALLY_KEY = "war/tally.json";
export const VOTER_PREFIX = "war/voters/";
export const IP_PREFIX = "war/ip/";
export const COOKIE = "dbx_war";
export const NEW_VOTERS_PER_IP_PER_DAY = 40;

const VOTER_ID = /^[a-f0-9]{32}$/;
const TALLY_RETRIES = 8;

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
  });
}

export function readVoterId(request) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) {
      const value = rest.join("=");
      return VOTER_ID.test(value) ? value : null;
    }
  }
  return null;
}

function newVoterId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function voterCookie(id) {
  return `${COOKIE}=${id}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function emptyTally() {
  return { aerospace: 0, quasoria: 0 };
}

function cleanTally(raw) {
  const tally = emptyTally();
  for (const choice of CHOICES) {
    const n = Number(raw && raw[choice]);
    tally[choice] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return tally;
}

// Count every voter object. Used only when the totals file is missing.
export async function recount(bucket) {
  const tally = emptyTally();
  let cursor;
  do {
    const page = await bucket.list({ prefix: VOTER_PREFIX, cursor, include: ["customMetadata"] });
    for (const object of page.objects || []) {
      const choice = object.customMetadata && object.customMetadata.choice;
      if (CHOICES.includes(choice)) tally[choice] += 1;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return tally;
}

async function readTally(bucket) {
  const object = await bucket.get(TALLY_KEY);
  if (!object) return { tally: null, etag: null };
  try {
    return { tally: cleanTally(await object.json()), etag: object.etag };
  } catch (_) {
    return { tally: null, etag: object.etag };
  }
}

export async function getTally(bucket) {
  const { tally } = await readTally(bucket);
  return tally || recount(bucket);
}

// Apply a change (+1 to one side, -1 to the other when a vote moves) without
// losing a concurrent update: write only if the file is unchanged since read.
export async function adjustTally(bucket, add, remove) {
  for (let attempt = 0; attempt < TALLY_RETRIES; attempt += 1) {
    const read = await readTally(bucket);
    // A missing or unreadable file is rebuilt from the voter objects, which
    // already include this vote, so nothing is added on top.
    const rebuilt = !read.tally;
    const tally = rebuilt ? await recount(bucket) : { ...read.tally };
    if (!rebuilt) {
      if (add) tally[add] += 1;
      if (remove) tally[remove] = Math.max(0, tally[remove] - 1);
    }
    const body = JSON.stringify({ ...tally, updatedAt: Date.now() });
    const options = { httpMetadata: { contentType: "application/json" } };
    if (read.etag) options.onlyIf = { etagMatches: read.etag };
    const written = await bucket.put(TALLY_KEY, body, options);
    if (written) return tally;
  }
  throw new Error("tally busy");
}

async function underIpLimit(bucket, request, salt) {
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Real-IP") || "";
  if (!ip) return true;
  const day = new Date().toISOString().slice(0, 10);
  const key = IP_PREFIX + day + "/" + (await sha256Hex(salt + "|" + day + "|" + ip));
  const object = await bucket.get(key);
  const count = object ? Number(await object.text()) || 0 : 0;
  if (count >= NEW_VOTERS_PER_IP_PER_DAY) return false;
  await bucket.put(key, String(count + 1));
  return true;
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch (_) {
    return false;
  }
}

function results(tally, mine) {
  return {
    aerospace: tally.aerospace,
    quasoria: tally.quasoria,
    total: tally.aerospace + tally.quasoria,
    mine: mine || null,
  };
}

export async function handleWarRequest(request, bucket, { salt = "" } = {}) {
  if (!bucket) return json({ error: "Voting is not connected yet." }, 503);

  const voterId = readVoterId(request);

  if (request.method === "GET") {
    const [tally, voter] = await Promise.all([
      getTally(bucket),
      voterId ? bucket.head(VOTER_PREFIX + voterId) : null,
    ]);
    return json(results(tally, voter?.customMetadata?.choice));
  }

  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });
  if (!sameOrigin(request)) return json({ error: "Vote from digitbox.dev." }, 403);

  let body;
  try {
    const text = await request.text();
    if (text.length > 200) throw new Error("too large");
    body = JSON.parse(text);
  } catch (_) {
    return json({ error: "Send {\"choice\": \"aerospace\"} or {\"choice\": \"quasoria\"}." }, 400);
  }
  const choice = body && body.choice;
  if (!CHOICES.includes(choice)) {
    return json({ error: "Choose aerospace or quasoria." }, 400);
  }

  let id = voterId;
  let previous = null;
  if (id) {
    const existing = await bucket.head(VOTER_PREFIX + id);
    previous = existing?.customMetadata?.choice || null;
    if (!existing) id = null;
  }
  const headers = {};
  if (!id) {
    if (!(await underIpLimit(bucket, request, salt))) {
      return json({ error: "Too many new votes from this network today." }, 429);
    }
    id = voterId || newVoterId();
    headers["Set-Cookie"] = voterCookie(id);
  }

  if (previous === choice) return json(results(await getTally(bucket), choice), 200, headers);

  await bucket.put(VOTER_PREFIX + id, JSON.stringify({ choice, at: Date.now() }), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: { choice },
  });
  const tally = await adjustTally(bucket, choice, CHOICES.includes(previous) ? previous : null);
  return json(results(tally, choice), 200, headers);
}
