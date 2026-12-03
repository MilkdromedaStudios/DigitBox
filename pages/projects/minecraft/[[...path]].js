import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// /projects/minecraft                  the launcher
// /projects/minecraft/<build>          a library build, e.g. /aerospace
// /projects/minecraft/community/<id>   an approved community build
// Opening and closing a build changes the address without leaving the page
// (shallow routing), so links to builds can be shared and Back closes them.
const BASE = "/projects/minecraft";

const SOURCE = "https://github.com/MilkdromedaStudios/all-of-eaglercraft";
const CATEGORIES = ["All", "Vanilla", "WASM", "Clients", "Modpacks", "Classic", "Community"];
const SUBMIT_CATEGORIES = ["Vanilla", "WASM", "Clients", "Modpacks", "Classic"];
// The middle card (index 2) sits in front of the others.
const FEATURED = [
  { needle: "EaglercraftX 1.8 EN", title: "EAGLERCRAFT 1.8", sub: "THE CLASSIC", art: "classic" },
  { needle: "Eaglercraft 1.12.2 WASM", title: "EAGLERCRAFT 1.12", sub: "THE ADVENTURE", art: "adventure" },
  { needle: "Aerospace Client", title: "AEROSPACE CLIENT", sub: "FEATURED CLIENT", art: "aerospace" }
];
// The build in the spotlight below the hero (see lib/minecraftBuilds.js).
const SPOTLIGHT = { needle: "Aerospace Client", title: "AEROSPACE CLIENT", edition: "26.3" };
// Short addresses for the featured builds (matched by part of the file name,
// like FEATURED). Every other build's address comes from its name.
const ALIASES = [
  { slug: "aerospace", needle: "Aerospace Client" },
  { slug: "eaglercraft-1.8", needle: "EaglercraftX 1.8 EN" },
  { slug: "eaglercraft-1.12", needle: "Eaglercraft 1.12.2 WASM" },
];
const EMPTY_SUBMISSION = { name: "", url: "", category: "Clients", author: "", description: "", contact: "", agree: false };

function cleanName(filename) {
  return filename.replace(/__[a-f0-9]{12,}\.html$/i, "").replace(/\.html$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
}
function classify(filename) {
  const s = filename.toLowerCase();
  if (/alpha|beta|v1\.0|1\.2\.5|1\.5\.2|1\.11|classic/.test(s)) return "Classic";
  if (/skyfactory|magic|explore|lite|tech|ultimate|modpack|modded|engineering|biomes/.test(s)) return "Modpacks";
  if (/client|astra|dragon|wurst|zeta|prism|camo|demon|hacked|gx|solar|reborn|archimedes/.test(s)) return "Clients";
  if (/wasm|jspi/.test(s)) return "WASM";
  return "Vanilla";
}
// "Aerospace Client 26.3" → "aerospace-client-26.3"
function slugify(name) {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9.]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "build";
}
// Gives every library build a unique address (aliases first, then names).
function withSlugs(builds) {
  const used = new Set();
  const take = (slug) => {
    let unique = slug;
    for (let n = 2; used.has(unique); n += 1) unique = slug + "-" + n;
    used.add(unique);
    return unique;
  };
  const slugs = new Map();
  for (const alias of ALIASES) {
    const build = builds.find((b) => !slugs.has(b.file) && b.file.includes(alias.needle)) || builds.find((b) => !slugs.has(b.file) && b.file.toLowerCase().includes(alias.needle.toLowerCase()));
    if (build) slugs.set(build.file, take(alias.slug));
  }
  // File order, so an address never depends on how the list is sorted.
  for (const build of [...builds].sort((a, b) => a.file.localeCompare(b.file))) {
    if (!slugs.has(build.file)) slugs.set(build.file, take(slugify(build.name)));
  }
  return builds.map((build) => ({ ...build, slug: slugs.get(build.file) }));
}
function buildPath(game) {
  return BASE + "/" + (game.community ? "community/" + encodeURIComponent(game.id) : game.slug);
}
function prettySize(bytes) {
  if (!bytes) return "SIZE UNKNOWN";
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
}
function glyphFor(category) {
  return category === "Clients" ? "⚔" : category === "WASM" ? "✦" : category === "Modpacks" ? "⛏" : category === "Classic" ? "▣" : "◆";
}
function sourceLink(game) {
  return game.community ? game.sourceUrl : SOURCE + "/blob/main/" + encodeURIComponent(game.file);
}
function playUrl(game) {
  return game.community ? "/api/minecraft/play?id=" + encodeURIComponent(game.id) : "/api/minecraft/play?file=" + encodeURIComponent(game.file);
}
// A link that opens this build straight away.
function shareUrl(game) {
  return window.location.origin + buildPath(game);
}
function VersionCard({ game, onPlay, number }) {
  return (
    <article className={"mc-version-card" + (game.spotlight ? " mc-version-spotlight" : "")} style={{ "--mc-delay": String(Math.min(number, 16) * 38) + "ms" }}>
      <div className="mc-card-art" data-kind={game.spotlight ? "Aerospace" : game.category}>
        <span className="mc-card-glyph" aria-hidden="true">{game.spotlight ? "✈" : glyphFor(game.category)}</span>
        <span className="mc-card-art-tag">{game.spotlight ? "Featured" : game.community ? "Community · " + game.category : game.category}</span>
      </div>
      <div className="mc-version-body">
        <h3 title={game.name}>{game.name}</h3>
        <div className="mc-version-meta"><span>{game.community ? (game.author ? "BY " + game.author.toUpperCase() : "COMMUNITY BUILD") : "HTML EDITION"}</span><span>{prettySize(game.size)}</span></div>
        {game.description ? <p className="mc-version-desc">{game.description}</p> : null}
        <div className="mc-version-actions">
          <button type="button" className="mc-block-button mc-small" onClick={() => onPlay(game)} aria-label={"Play " + game.name}><span aria-hidden="true">▶</span> PLAY</button>
          <a className="mc-text-link" href={sourceLink(game)} target="_blank" rel="noreferrer" aria-label={"View " + game.name + " source on GitHub"}>SOURCE ↗</a>
        </div>
      </div>
    </article>
  );
}

function SubmitForm() {
  const [form, setForm] = useState(EMPTY_SUBMISSION);
  const [state, setState] = useState({ busy: false, error: "", fields: {}, done: false });
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, error: "", fields: {}, done: false });
    try {
      const response = await fetch("/api/minecraft/submissions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(data.error || "Couldn't send your build. Try again."), { fields: data.fields || {} });
      setForm(EMPTY_SUBMISSION);
      setState({ busy: false, error: "", fields: {}, done: true });
    } catch (error) {
      setState({ busy: false, error: error.message, fields: error.fields || {}, done: false });
    }
  }

  const err = (field) => state.fields[field] ? <small className="mc-field-error" id={"mc-err-" + field} role="alert">{state.fields[field]}</small> : null;
  const describedBy = (field, hint) => [state.fields[field] ? "mc-err-" + field : "", hint ? "mc-hint-" + field : ""].filter(Boolean).join(" ") || undefined;

  if (state.done) {
    return (
      <div className="mc-submit-done" role="status">
        <strong>BUILD RECEIVED ✓</strong>
        <p>Thanks! Your build is waiting for review. Once it&apos;s approved it shows up in the library under <b>Community</b>.</p>
        <button type="button" className="mc-outline-button" onClick={() => setState({ busy: false, error: "", fields: {}, done: false })}>SUBMIT ANOTHER</button>
      </div>
    );
  }

  return (
    <form className="mc-submit-form" onSubmit={submit} noValidate>
      <label className="mc-field">
        <span>Build name *</span>
        <input value={form.name} onChange={set("name")} maxLength={80} required aria-invalid={Boolean(state.fields.name)} aria-describedby={describedBy("name")} placeholder="My Eaglercraft Client 1.8" />
        {err("name")}
      </label>
      <label className="mc-field">
        <span>GitHub link to the .html file *</span>
        <input value={form.url} onChange={set("url")} type="url" inputMode="url" maxLength={400} required aria-invalid={Boolean(state.fields.url)} aria-describedby={describedBy("url", true)} placeholder="https://github.com/you/repo/blob/main/client.html" />
        <small className="mc-field-hint" id="mc-hint-url">A public GitHub repository. The build must be a single, standalone HTML file.</small>
        {err("url")}
      </label>
      <div className="mc-field-row">
        <label className="mc-field">
          <span>Category *</span>
          <select value={form.category} onChange={set("category")} aria-invalid={Boolean(state.fields.category)} aria-describedby={describedBy("category")}>
            {SUBMIT_CATEGORIES.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          {err("category")}
        </label>
        <label className="mc-field">
          <span>Creator name</span>
          <input value={form.author} onChange={set("author")} maxLength={60} aria-invalid={Boolean(state.fields.author)} aria-describedby={describedBy("author")} placeholder="Shown on the card" />
          {err("author")}
        </label>
      </div>
      <label className="mc-field">
        <span>Short description</span>
        <textarea value={form.description} onChange={set("description")} maxLength={300} rows={3} aria-invalid={Boolean(state.fields.description)} aria-describedby={describedBy("description")} placeholder="What makes this build worth playing?" />
        {err("description")}
      </label>
      <label className="mc-field">
        <span>Contact (optional, only admins see it)</span>
        <input value={form.contact} onChange={set("contact")} maxLength={120} aria-invalid={Boolean(state.fields.contact)} aria-describedby={describedBy("contact")} placeholder="Discord or GitHub username" />
        {err("contact")}
      </label>
      <label className="mc-check">
        <input type="checkbox" checked={form.agree} onChange={set("agree")} aria-invalid={Boolean(state.fields.agree)} aria-describedby={describedBy("agree")} />
        <span>I made this build or have the right to share it, and I agree to the <Link href="/terms#community-builds">Terms</Link> and <Link href="/privacy#minecraft">Privacy Policy</Link>.</span>
      </label>
      {err("agree")}
      {state.error && !Object.keys(state.fields).length ? <p className="mc-field-error" role="alert">{state.error}</p> : null}
      <button type="submit" className="mc-block-button" disabled={state.busy}>{state.busy ? "SENDING…" : "▲ SUBMIT BUILD"}</button>
    </form>
  );
}

export default function MinecraftPage() {
  const router = useRouter();
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [frameKey, setFrameKey] = useState(0);
  const [gameLoading, setGameLoading] = useState(false);
  const [backend, setBackend] = useState("");
  const [community, setCommunity] = useState([]);
  const [communityLoaded, setCommunityLoaded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [notice, setNotice] = useState("");
  const playRef = useRef(null);
  const searchRef = useRef(null);
  const controller = useRef(null);
  // Whether this page pushed the open build's address, so closing can go Back.
  const openedHere = useRef(false);

  useEffect(() => {
    controller.current = new AbortController();
    let live = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/minecraft/catalog", { signal: controller.current.signal });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.files)) throw new Error(data.error || "Could not read the game repository.");
        if (live) setBackend(data.backend || "github-api");
        if (live) setGames(withSlugs(data.files.map((f) => ({
          ...f,
          name: cleanName(f.name),
          file: f.name,
          category: classify(f.name),
          spotlight: f.name.includes(SPOTLIGHT.needle)
        }))).sort((a, b) => (b.spotlight - a.spotlight) || a.name.localeCompare(b.name, undefined, { numeric: true })));
      } catch (err) {
        if (live && err.name !== "AbortError") setError(err.message || "Could not load games.");
      } finally {
        if (live) setLoading(false);
      }
    }
    async function loadCommunity() {
      try {
        const response = await fetch("/api/minecraft/submissions", { signal: controller.current.signal });
        const data = await response.json();
        if (live && Array.isArray(data.builds)) setCommunity(data.builds.map((b) => ({ ...b, community: true, file: "community:" + b.id })));
      } catch {
        // Community builds are optional; the library works without them.
      } finally {
        if (live) setCommunityLoaded(true);
      }
    }
    load();
    loadCommunity();
    return () => { live = false; controller.current?.abort(); };
  }, []);

  // The open build comes from the address: /projects/minecraft/<slug> or
  // /projects/minecraft/community/<id>.
  const routeKey = router.isReady ? [].concat(router.query.path || []).join("/") : "";
  const active = useMemo(() => {
    if (!routeKey) return null;
    const parts = routeKey.split("/");
    if (parts.length === 2 && parts[0] === "community") return community.find((g) => g.id === parts[1]) || null;
    if (parts.length === 1) return games.find((g) => g.slug === parts[0]) || null;
    return null;
  }, [routeKey, games, community]);
  const waiting = Boolean(routeKey) && !active && (loading || (routeKey.startsWith("community/") && !communityLoaded));
  const activeId = active ? active.file : "";

  // A new build (or Back/Forward to one) starts loading from scratch.
  useEffect(() => {
    if (!activeId) return;
    setCopied(false);
    setGameLoading(true);
    setFrameKey((n) => n + 1);
  }, [activeId]);

  // An address that doesn't match any build goes back to the launcher.
  useEffect(() => {
    if (!routeKey || active || waiting) return;
    setNotice("That build isn't available any more. Pick another one below.");
    openedHere.current = false;
    router.replace(BASE, undefined, { shallow: true, scroll: false });
  }, [routeKey, active, waiting, router]);

  // Old shared links (?play=<file> or ?build=<id>) move to the new addresses.
  useEffect(() => {
    if (!router.isReady || routeKey || loading) return;
    const params = new URLSearchParams(window.location.search);
    const file = params.get("play");
    const id = params.get("build");
    if (!file && !id) return;
    if (id && !communityLoaded) return;
    const game = file ? games.find((g) => g.file === file) : community.find((g) => g.id === id);
    router.replace(game ? buildPath(game) : BASE, undefined, { shallow: true, scroll: false });
    if (!game) setNotice("That build isn't available any more. Pick another one below.");
  }, [router, routeKey, loading, games, community, communityLoaded]);

  const close = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    if (openedHere.current) router.back();
    else router.push(BASE, undefined, { shallow: true, scroll: false });
    openedHere.current = false;
  }, [router]);

  useEffect(() => {
    if (!routeKey) return;
    const onKey = (event) => { if (event.key === "Escape" && !document.fullscreenElement) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [routeKey, close]);

  useEffect(() => {
    document.body.classList.toggle("mc-modal-open", Boolean(active || waiting));
    return () => document.body.classList.remove("mc-modal-open");
  }, [active, waiting]);

  const all = useMemo(() => games.concat(community), [games, community]);
  const filtered = useMemo(() => all.filter((game) => (category === "All" || (category === "Community" ? game.community : !game.community && game.category === category)) && (!query.trim() || game.name.toLowerCase().includes(query.trim().toLowerCase()) || (game.author || "").toLowerCase().includes(query.trim().toLowerCase()))), [all, category, query]);
  const featured = useMemo(() => FEATURED.map((card) => ({ ...card, game: games.find((g) => g.file.includes(card.needle)) || games.find((g) => g.file.toLowerCase().includes(card.needle.toLowerCase())) })).filter((card) => card.game), [games]);
  const spotlight = useMemo(() => games.find((g) => g.spotlight), [games]);

  function play(game) {
    if (!game) {
      document.getElementById("mc-library")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    setNotice("");
    setControlsOpen(true);
    const path = buildPath(game);
    if (routeKey && active && buildPath(active) === path) return;
    // Opening from inside an open build replaces it, so Back still leaves.
    if (routeKey) router.replace(path, undefined, { shallow: true, scroll: false });
    else {
      openedHere.current = true;
      router.push(path, undefined, { shallow: true, scroll: false });
    }
  }
  function restart() {
    setFrameKey((k) => k + 1);
    setGameLoading(true);
  }
  function filterTo(name) {
    setCategory(name);
    document.getElementById("mc-library")?.scrollIntoView({ behavior: "smooth" });
  }
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else playRef.current?.requestFullscreen?.().catch(() => {});
  }
  async function copyLink() {
    const link = shareUrl(active);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this link to the build:", link);
    }
  }
  const gameUrl = active ? playUrl(active) : "";
  const backendLabel = error ? "OFFLINE" : backend === "snapshot" ? "BACKUP LIST" : "GITHUB SOURCE";

  return (
    <>
      <Head>
        <title>{active ? active.name + " — Minecraft — DigitBox" : "Minecraft — DigitBox"}</title>
        <meta name="description" content="Play Eaglercraft Minecraft editions, clients, and modpacks straight from DigitBox. Browse versions and launch a game in your browser." />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap" rel="stylesheet" />
      </Head>
      <div className="mc-root" id="mc-home">
        <header className="mc-nav">
          <div className="mc-nav-left"><Link className="mc-brand" href="/games" aria-label="Back to DigitBox games">eaglercraft <span className="mc-creeper" aria-hidden="true">▦</span></Link>
            <nav className="mc-links" aria-label="Minecraft navigation">
              <a className="mc-link mc-selected" href="#mc-home">Home</a>
              <a className="mc-link" href="#mc-library">Play</a>
              <button className="mc-link" type="button" onClick={() => filterTo("Clients")}>Clients</button>
              <button className="mc-link" type="button" onClick={() => filterTo("Modpacks")}>Modpacks</button>
              <a className="mc-link" href="#mc-submit">Submit</a>
            </nav>
          </div>
          <div className="mc-nav-right"><span className="mc-nav-edition">JAVA · BROWSER EDITION</span><Link href="/games" className="mc-nav-back">← DIGITBOX</Link><a href="#mc-library" className="mc-block-button mc-top-play">▶ PLAY NOW</a></div>
        </header>

        <main>
          <section className="mc-hero" aria-labelledby="mc-hero-title">
            <div className="mc-world-bg" aria-hidden="true"><i className="mc-star mc-star-a" /><i className="mc-star mc-star-b" /><i className="mc-star mc-star-c" /><i className="mc-hill mc-hill-a" /><i className="mc-hill mc-hill-b" /><i className="mc-hill mc-hill-c" /></div>
            <div className="mc-hero-content">
              <div className="mc-eyebrow"><span className="mc-live-dot" /> MINECRAFT IN YOUR BROWSER</div>
              <h1 id="mc-hero-title">PLAY<br /><span>MINECRAFT</span><br />ANYWHERE.</h1>
              <p className="mc-hero-copy">Explore blocky worlds, survive adventures, and try community-made clients. No installation. Just pick a build and play.</p>
              <div className="mc-hero-actions"><a href="#mc-library" className="mc-block-button mc-hero-play">▶ PLAY NOW <span>↗</span></a><button type="button" onClick={() => filterTo("All")} className="mc-outline-button">▦ BROWSE EDITIONS</button></div>
              {notice ? <p className="mc-notice" role="status">{notice}</p> : null}
              <div className="mc-hero-stats"><span>◈ <strong>{loading ? "..." : all.length}</strong> builds available</span><span>✦ Instant browser play</span><span>⌘ Powered by GitHub</span></div>
            </div>
            <div className="mc-feature-stack" aria-label="Featured Minecraft versions">
              {(featured.length ? featured : FEATURED).map((card, i) => (
                <button type="button" onClick={() => play(card.game)} className={"mc-feature mc-feature-" + i} key={card.title} aria-label={"Play " + card.title}>
                  <div className={"mc-feature-image mc-feature-" + card.art} />
                  <div className="mc-feature-sheen" />
                  <span className="mc-feature-type">{card.sub}</span>
                  <span className="mc-feature-footer"><span>{card.title}</span><b className="mc-feature-play">▶</b></span>
                </button>
              ))}
            </div>
            <div className="mc-scroll-cue">SCROLL TO EXPLORE <span>↓</span></div>
          </section>

          <section className="mc-spotlight" aria-labelledby="mc-spotlight-title">
            <div className="mc-spotlight-art" aria-hidden="true"><span className="mc-spotlight-plane">✈</span><i /><i /><i /></div>
            <div className="mc-spotlight-copy">
              <div className="mc-section-overline">★ FEATURED CLIENT</div>
              <h2 id="mc-spotlight-title">{SPOTLIGHT.title} <span>{SPOTLIGHT.edition}</span></h2>
              <p>Featured on DigitBox: a community client built on Eaglercraft {SPOTLIGHT.edition}. Launch it straight in your browser, with nothing to install.</p>
              <div className="mc-spotlight-meta"><span>⚔ CLIENT</span><span>◈ {spotlight ? prettySize(spotlight.size) : "…"}</span><span>✦ BROWSER EDITION</span></div>
              <div className="mc-hero-actions">
                <button type="button" className="mc-block-button mc-hero-play" onClick={() => play(spotlight)} disabled={!spotlight && loading}>▶ PLAY AEROSPACE</button>
                {spotlight ? <a className="mc-outline-button" href={sourceLink(spotlight)} target="_blank" rel="noreferrer">SOURCE ↗</a> : null}
              </div>
            </div>
          </section>

          <section id="mc-library" className="mc-library">
            <div className="mc-section-overline">▰ CHOOSE YOUR ADVENTURE</div>
            <div className="mc-library-heading"><div><h2>GAME <span>LIBRARY</span></h2><p>Every available HTML build from the public <a href={SOURCE} target="_blank" rel="noreferrer">all-of-eaglercraft ↗</a> repository, plus approved community builds. The catalog refreshes automatically.</p></div><div className="mc-total"><strong>{loading ? "…" : all.length}</strong><span>AVAILABLE BUILDS</span></div></div>
            <div className="mc-toolbar">
              <div className="mc-filters" role="group" aria-label="Filter Minecraft games">
                {CATEGORIES.map((name) => <button key={name} className={"mc-filter" + (category === name ? " mc-filter-on" : "")} type="button" onClick={() => setCategory(name)} aria-pressed={category === name}>{name}</button>)}
              </div>
              <div className="mc-search"><span aria-hidden="true">⌕</span><input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search builds..." aria-label="Search builds" type="search" />{query && <button type="button" onClick={() => { setQuery(""); searchRef.current?.focus(); }} aria-label="Clear search">×</button>}</div>
            </div>
            <div className="mc-results-line"><span>{loading ? "CONNECTING TO GAME REPOSITORY..." : error ? "CONNECTION ERROR" : "SHOWING " + filtered.length + " OF " + all.length + " BUILDS"}</span><span className="mc-green" title={backend === "snapshot" ? "GitHub couldn't be reached, so a saved copy of the list is shown. Games still load." : undefined}>● {backendLabel}</span></div>
            {loading ? <div className="mc-status"><span className="mc-spinner" /> Fetching Minecraft builds from GitHub...</div> :
             error ? <div className="mc-status mc-error"><span>⚠ {error}</span><button onClick={() => window.location.reload()} className="mc-block-button" type="button">↻ RETRY</button></div> :
             filtered.length ? <div className="mc-version-grid">{filtered.map((game, index) => <VersionCard game={game} onPlay={play} number={index} key={game.file} />)}</div> :
             <div className="mc-status">{category === "Community" && !query ? <>No community builds yet. <a href="#mc-submit" className="mc-inline-link">Be the first to submit one</a></> : <>No builds match your search. <button type="button" onClick={() => { setQuery(""); setCategory("All"); }}>Show all editions</button></>}</div>}
          </section>

          <section id="mc-submit" className="mc-submit" aria-labelledby="mc-submit-title">
            <div className="mc-submit-intro">
              <div className="mc-section-overline">▲ SHARE YOUR BUILD</div>
              <h2 id="mc-submit-title">SUBMIT A <span>PROJECT</span></h2>
              <p>Made an Eaglercraft client, modpack or version? Send us the GitHub link. Every submission is reviewed before it appears in the library under <b>Community</b>.</p>
              <ul>
                <li>Single, standalone <code>.html</code> builds in a public GitHub repository.</li>
                <li>We save the exact version you submit, so updates need a new submission.</li>
                <li>Community builds run isolated from your DigitBox account. Some may not keep saved worlds.</li>
                <li>No malware, account stealers or content you don&apos;t have the right to share.</li>
              </ul>
            </div>
            <SubmitForm />
          </section>
        </main>
        <footer className="mc-footer"><div><span className="mc-footer-brand">DIGITBOX<span> × </span>MINECRAFT</span><p>Unofficial browser launcher. Not affiliated with Mojang or Microsoft. Community game builds retain their respective authorship.</p></div><nav className="mc-footer-links" aria-label="Minecraft page links"><Link href="/guides/minecraft-browser-builds">GUIDE</Link><Link href="/privacy#minecraft">PRIVACY</Link><Link href="/terms#community-builds">TERMS</Link><a href={SOURCE} target="_blank" rel="noreferrer">VIEW GAME REPOSITORY ↗</a></nav></footer>
      </div>

      {(active || waiting) && <div className="mc-player-backdrop" role="presentation">
        <div className="mc-player" ref={playRef} role="dialog" aria-modal="true" aria-label={active ? "Playing " + active.name : "Loading build"}>
          <div className="mc-player-stage">
            {(gameLoading || !active) && <div className="mc-game-wait"><span className="mc-spinner" /><strong>LOADING WORLD...</strong>{active ? <b className="mc-game-wait-name">{active.name}</b> : null}<small>Larger builds may take a moment to load.</small></div>}
            {active && <iframe key={activeId + ":" + frameKey} title={"Minecraft: " + active.name} src={gameUrl} onLoad={() => setGameLoading(false)} allow="autoplay; fullscreen; gamepad" allowFullScreen sandbox={active.community ? "allow-scripts allow-pointer-lock allow-downloads allow-forms allow-modals" : "allow-scripts allow-same-origin allow-pointer-lock allow-downloads allow-forms allow-modals"} />}
          </div>
          <div className={"mc-float" + (controlsOpen ? "" : " mc-float-closed")} role="toolbar" aria-label="Game controls">
            {controlsOpen && active ? <>
              <button type="button" className="mc-float-btn" onClick={restart} aria-label="Restart build" data-tip="Restart">↻</button>
              <button type="button" className="mc-float-btn" onClick={fullscreen} aria-label="Fullscreen" data-tip="Fullscreen">⛶</button>
              <button type="button" className="mc-float-btn" onClick={copyLink} aria-label={copied ? "Link copied" : "Copy a link to this build"} data-tip={copied ? "Copied!" : "Share"}>{copied ? "✓" : "🔗"}</button>
              <a className="mc-float-btn" href={gameUrl} target="_blank" rel="noopener noreferrer" aria-label="Open game in a new tab" data-tip="New tab">↗</a>
            </> : null}
            {active ? <button type="button" className="mc-float-btn mc-float-toggle" onClick={() => setControlsOpen((open) => !open)} aria-expanded={controlsOpen} aria-label={controlsOpen ? "Hide controls" : "Show controls"} data-tip={controlsOpen ? "Hide" : "Controls"}>{controlsOpen ? "›" : "☰"}</button> : null}
            <button type="button" className="mc-float-btn mc-float-exit" onClick={close} aria-label="Exit game" data-tip="Exit">✕</button>
          </div>
        </div>
      </div>}
    </>
  );
}
