import Head from "next/head";
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../components/Icon";

// An in-site web browser: tabs, an address bar, back/forward and a start
// page. Sites load straight from the visitor's own browser inside a frame;
// nothing is relayed through DigitBox. Sites that refuse to be shown inside
// other sites are detected (/api/browser/check reads only their headers) and
// open in a pop-out window the tab keeps track of instead (straight away
// when the site is already known to refuse frames).

const NEW_TAB = "digitbox:newtab";
const STORE_KEY = "digitbox.browser.tabs";
const ENGINE_KEY = "digitbox.browser.engine";

const ENGINES = {
  kiddle: { label: "Kiddle", url: (q) => "https://kiddle.co/s.php?q=" + encodeURIComponent(q) },
  bing: { label: "Bing", url: (q) => "https://www.bing.com/search?adlt=strict&q=" + encodeURIComponent(q) },
};

// Sites that are happy to be shown inside other sites.
const QUICK_LINKS = [
  { label: "DigitBox Games", url: "/games", icon: "🎮", hue: 270 },
  { label: "Minecraft", url: "/projects/minecraft", icon: "⛏️", hue: 108 },
  { label: "Kiddle", url: "https://kiddle.co/", icon: "🔎", hue: 210 },
  { label: "Simple Wikipedia", url: "https://simple.wikipedia.org/wiki/Main_Page", icon: "📚", hue: 0 },
  { label: "Wikipedia", url: "https://en.wikipedia.org/wiki/Main_Page", icon: "🌐", hue: 150 },
  { label: "Desmos", url: "https://www.desmos.com/calculator", icon: "📈", hue: 130 },
  { label: "GeoGebra", url: "https://www.geogebra.org/calculator", icon: "📐", hue: 260 },
  { label: "Excalidraw", url: "https://excalidraw.com/", icon: "✏️", hue: 240 },
  { label: "Photopea", url: "https://www.photopea.com/", icon: "🖼️", hue: 195 },
  { label: "OpenStreetMap", url: "https://www.openstreetmap.org/export/embed.html", icon: "🗺️", hue: 95 },
  { label: "Internet Archive", url: "https://archive.org/", icon: "🏛️", hue: 30 },
  { label: "Coolmath Games", url: "https://www.coolmathgames.com/", icon: "➗", hue: 320 },
];

// Popular sites that never allow frames: these open in a window right away,
// while the click still counts as a user action (popup blockers allow it).
const KNOWN_BLOCKED = new Set([
  "google.com", "youtube.com", "github.com", "reddit.com", "twitter.com", "x.com", "facebook.com", "instagram.com",
  "tiktok.com", "discord.com", "twitch.tv", "amazon.com", "netflix.com", "duckduckgo.com", "khanacademy.org",
  "scratch.mit.edu", "roblox.com", "minecraft.net", "chess.com", "lichess.org", "spotify.com", "linkedin.com",
  "microsoft.com", "office.com", "apple.com", "yahoo.com", "classroom.google.com", "docs.google.com", "drive.google.com",
]);
// Hosts this session's checks found blocked.
const blockedHosts = new Set();

function siteHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function knownBlocked(url) {
  if (url.startsWith("http://")) return true;
  const host = siteHost(url);
  if (!host) return false;
  if (blockedHosts.has(host)) return true;
  for (const blocked of KNOWN_BLOCKED) if (host === blocked || host.endsWith("." + blocked)) return true;
  return false;
}

// Pop-out windows. Opened detached (noopener) so the site can't reach back
// into DigitBox, which also means the window can't be tracked or closed
// from here: the tab just remembers it popped this page out.
function openWindow(url) {
  const width = Math.min(1200, Math.round(window.screen.availWidth * 0.8));
  const height = Math.min(820, Math.round(window.screen.availHeight * 0.85));
  const left = Math.round((window.screen.availWidth - width) / 2);
  const top = Math.round((window.screen.availHeight - height) / 2);
  window.open(url, "_blank", "popup,noopener,noreferrer,width=" + width + ",height=" + height + ",left=" + left + ",top=" + top);
}

let nextId = 1;
const newTab = (url = NEW_TAB) => ({ id: nextId++, history: [url], index: 0, title: "" });

// What the address bar means: a DigitBox path, a web address, or a search.
function resolveInput(raw, engine) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (text.startsWith("/")) return text;
  if (/^https?:\/\//i.test(text)) return text;
  if (!/\s/.test(text) && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(text)) return "https://" + text;
  return (ENGINES[engine] || ENGINES.kiddle).url(text);
}

function isInternal(url) {
  return url.startsWith("/");
}

function hostOf(url) {
  if (url === NEW_TAB) return "New tab";
  if (isInternal(url)) return "DigitBox";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function faviconFor(url) {
  if (url === NEW_TAB || isInternal(url)) return "";
  try {
    return new URL(url).origin + "/favicon.ico";
  } catch {
    return "";
  }
}

function readStored(key, fallback) {
  try {
    const value = window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(storage, key, value) {
  try {
    window[storage].setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing: the browser still works, it just doesn't remember.
  }
}

const checks = new Map();
// { embeddable, reason } for an external URL, cached for the session.
function checkFrame(url) {
  if (!checks.has(url)) {
    checks.set(
      url,
      fetch("/api/browser/check?url=" + encodeURIComponent(url))
        .then((response) => response.json())
        .then((body) => {
          if (body.embeddable === false) blockedHosts.add(siteHost(url));
          return { embeddable: body.embeddable !== false, reason: body.reason || "" };
        })
        .catch(() => ({ embeddable: true, reason: "" }))
    );
  }
  return checks.get(url);
}

function StartPage({ onOpen, engine, setEngine }) {
  const [query, setQuery] = useState("");
  return (
    <div className="browser-start">
      <div className="browser-start-inner">
        <div className="browser-start-logo"><Icon name="globe" size={40} /><span>DigitBox Browser</span></div>
        <form
          className="browser-start-search"
          onSubmit={(event) => {
            event.preventDefault();
            const target = resolveInput(query, engine);
            if (target) onOpen(target);
          }}
        >
          <Icon name="search" size={20} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search or type a web address" aria-label="Search or type a web address" autoFocus />
          <select value={engine} onChange={(event) => setEngine(event.target.value)} aria-label="Search engine">
            {Object.entries(ENGINES).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
          </select>
        </form>
        <div className="browser-quick" role="list">
          {QUICK_LINKS.map((link) => (
            <button key={link.url} type="button" role="listitem" className="browser-quick-link" style={{ "--h": link.hue }} onClick={() => onOpen(link.url)}>
              <span className="browser-quick-icon" aria-hidden="true">{link.icon}</span>
              <span>{link.label}</span>
            </button>
          ))}
        </div>
        <p className="browser-start-note">Pages open right here. Sites that don&apos;t allow being shown inside other sites open in a pop-out window instead.</p>
      </div>
    </div>
  );
}

function BlockedCard({ url, reason, popped, onPopOut }) {
  if (popped) {
    return (
      <div className="browser-blocked">
        <Icon name="expand" size={36} />
        <h2>{hostOf(url)} opened in its own window</h2>
        <p>This site doesn&apos;t allow being shown inside other websites, so it opened in a separate window. If nothing appeared, your browser may have blocked the pop-up.</p>
        <div className="browser-blocked-actions">
          <button type="button" className="hub-pill-btn is-primary" onClick={onPopOut}><Icon name="expand" size={18} />Open again</button>
          <a className="hub-pill-btn" href={url} target="_blank" rel="noopener noreferrer"><Icon name="external" size={18} />New browser tab</a>
        </div>
      </div>
    );
  }
  return (
    <div className="browser-blocked">
      <Icon name="lock" size={36} />
      <h2>{hostOf(url)} can&apos;t be shown here</h2>
      <p>
        {reason === "insecure"
          ? "This page isn't secure (http), so it can't load inside DigitBox. It can still open in its own window."
          : "This site doesn't allow being shown inside other websites. Open it in a window instead."}
      </p>
      <div className="browser-blocked-actions">
        <button type="button" className="hub-pill-btn is-primary" onClick={onPopOut}><Icon name="expand" size={18} />Open in a window</button>
        <a className="hub-pill-btn" href={url} target="_blank" rel="noopener noreferrer"><Icon name="external" size={18} />New browser tab</a>
      </div>
    </div>
  );
}

export default function BrowserPage() {
  const [tabs, setTabs] = useState(() => [newTab()]);
  const [activeId, setActiveId] = useState(tabs[0].id);
  const [address, setAddress] = useState("");
  const [engine, setEngineState] = useState("kiddle");
  const [frameKey, setFrameKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [verdict, setVerdict] = useState({ url: "", embeddable: true, reason: "" });
  const [restored, setRestored] = useState(false);
  // "tabId url" of pages this session popped out into their own window.
  const [poppedOut, setPoppedOut] = useState(() => new Set());
  const markPopped = useCallback((tabId, target) => setPoppedOut((current) => new Set(current).add(tabId + " " + target)), []);
  const shellRef = useRef(null);
  const addressRef = useRef(null);

  const active = tabs.find((tab) => tab.id === activeId) || tabs[0];
  const url = active.history[active.index];
  const external = url !== NEW_TAB && !isInternal(url);

  // Restore this browser session's tabs and the chosen search engine.
  useEffect(() => {
    const stored = readStored(STORE_KEY, null);
    if (Array.isArray(stored?.tabs) && stored.tabs.length) {
      const restoredTabs = stored.tabs
        .filter((tab) => Array.isArray(tab.history) && tab.history.length)
        .slice(0, 12)
        .map((tab) => ({ ...newTab(), history: tab.history.slice(-30).map(String), index: Math.min(tab.index || 0, tab.history.slice(-30).length - 1) }));
      if (restoredTabs.length) {
        setTabs(restoredTabs);
        setActiveId(restoredTabs[Math.min(stored.active || 0, restoredTabs.length - 1)].id);
      }
    }
    const savedEngine = readStored(ENGINE_KEY, "kiddle");
    if (ENGINES[savedEngine]) setEngineState(savedEngine);
    setRestored(true);
  }, []);

  useEffect(() => {
    if (!restored) return;
    writeStored("sessionStorage", STORE_KEY, {
      tabs: tabs.map(({ history, index }) => ({ history, index })),
      active: Math.max(0, tabs.findIndex((tab) => tab.id === activeId)),
    });
  }, [tabs, activeId, restored]);

  const setEngine = useCallback((value) => {
    setEngineState(value);
    writeStored("localStorage", ENGINE_KEY, value);
  }, []);

  // The address bar follows the page being shown.
  useEffect(() => {
    setAddress(url === NEW_TAB ? "" : url);
  }, [url, activeId]);

  // Check external pages before trusting the frame.
  useEffect(() => {
    if (!external) return undefined;
    let live = true;
    setVerdict({ url, embeddable: true, reason: "" });
    checkFrame(url).then((result) => {
      if (live) setVerdict({ url, ...result });
    });
    return () => {
      live = false;
    };
  }, [url, external]);

  useEffect(() => {
    setLoading(url !== NEW_TAB);
  }, [url, frameKey]);

  const updateActive = useCallback(
    (change) => setTabs((current) => current.map((tab) => (tab.id === activeId ? change(tab) : tab))),
    [activeId]
  );

  const open = useCallback(
    (target) => {
      if (!target) return;
      // Still inside the click or Enter, so a popup blocker lets it through.
      if (!isInternal(target) && target !== NEW_TAB && knownBlocked(target)) {
        openWindow(target);
        markPopped(activeId, target);
      }
      updateActive((tab) => {
        const history = [...tab.history.slice(0, tab.index + 1), target].slice(-30);
        return { ...tab, history, index: history.length - 1 };
      });
      setFrameKey((n) => n + 1);
    },
    [updateActive, activeId, markPopped]
  );

  const go = (step) => {
    updateActive((tab) => ({ ...tab, index: Math.max(0, Math.min(tab.history.length - 1, tab.index + step)) }));
    setFrameKey((n) => n + 1);
  };

  function addTab() {
    const tab = newTab();
    setTabs((current) => [...current, tab].slice(-12));
    setActiveId(tab.id);
    window.setTimeout(() => addressRef.current?.focus(), 0);
  }

  function closeTab(id) {
    setTabs((current) => {
      if (current.length === 1) return [newTab()];
      const index = current.findIndex((tab) => tab.id === id);
      const rest = current.filter((tab) => tab.id !== id);
      if (id === activeId) setActiveId(rest[Math.max(0, index - 1)].id);
      return rest;
    });
  }

  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else shellRef.current?.requestFullscreen?.().catch(() => {});
  }

  const blocked = (external && knownBlocked(url)) || (external && verdict.url === url && !verdict.embeddable);
  const popped = blocked && poppedOut.has(active.id + " " + url);
  const tabLabel = (tab) => hostOf(tab.history[tab.index]);

  return (
    <>
      <Head>
        <title>Browser - DigitBox</title>
        <meta name="description" content="Browse the web in tabs, right inside DigitBox." />
        <meta name="robots" content="noindex,follow" />
      </Head>

      <div className="browser" ref={shellRef}>
        <div className="browser-tabs" role="tablist" aria-label="Browser tabs">
          {tabs.map((tab) => {
            const tabUrl = tab.history[tab.index];
            const icon = faviconFor(tabUrl);
            return (
              <div key={tab.id} className={"browser-tab" + (tab.id === activeId ? " is-active" : "")} role="presentation">
                <button type="button" role="tab" aria-selected={tab.id === activeId} className="browser-tab-main" onClick={() => setActiveId(tab.id)} title={tabUrl === NEW_TAB ? "New tab" : tabUrl}>
                  {icon ? <img src={icon} alt="" width={16} height={16} onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} /> : <Icon name={tabUrl === NEW_TAB ? "globe" : "home"} size={16} />}
                  <span>{tabLabel(tab)}</span>
                </button>
                <button type="button" className="browser-tab-close" onClick={() => closeTab(tab.id)} aria-label={"Close " + tabLabel(tab)}>
                  <Icon name="close" size={14} />
                </button>
              </div>
            );
          })}
          <button type="button" className="browser-tab-add" onClick={addTab} aria-label="New tab" title="New tab" disabled={tabs.length >= 12}>
            <Icon name="plus" size={18} />
          </button>
        </div>

        <div className="browser-bar">
          <button type="button" className="browser-btn" onClick={() => go(-1)} disabled={active.index === 0} aria-label="Back" title="Back"><Icon name="back" size={18} /></button>
          <button type="button" className="browser-btn is-forward" onClick={() => go(1)} disabled={active.index >= active.history.length - 1} aria-label="Forward" title="Forward"><Icon name="back" size={18} /></button>
          <button type="button" className="browser-btn" onClick={() => setFrameKey((n) => n + 1)} disabled={url === NEW_TAB} aria-label="Reload" title="Reload"><Icon name="reload" size={18} /></button>
          <button type="button" className="browser-btn" onClick={() => open(NEW_TAB)} aria-label="Start page" title="Start page"><Icon name="home" size={18} /></button>
          <form
            className="browser-address"
            onSubmit={(event) => {
              event.preventDefault();
              const target = resolveInput(address, engine);
              if (target) open(target);
              addressRef.current?.blur();
            }}
          >
            <Icon name={external ? "lock" : "search"} size={16} />
            <input
              ref={addressRef}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              onFocus={(event) => event.target.select()}
              placeholder="Search or type a web address"
              aria-label="Address"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              inputMode="url"
            />
          </form>
          {url !== NEW_TAB && (
            <a className="browser-btn" href={url} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab" title="Open in a new tab"><Icon name="external" size={18} /></a>
          )}
          <button type="button" className="browser-btn" onClick={fullscreen} aria-label="Fullscreen" title="Fullscreen"><Icon name="expand" size={18} /></button>
        </div>
        <div className={"browser-progress" + (loading && !blocked ? " is-loading" : "")} aria-hidden="true" />

        <div className="browser-view">
          {url === NEW_TAB ? (
            <StartPage onOpen={open} engine={engine} setEngine={setEngine} />
          ) : blocked ? (
            <BlockedCard
              url={url}
              reason={verdict.url === url ? verdict.reason : url.startsWith("http://") ? "insecure" : "frame-blocked"}
              popped={popped}
              onPopOut={() => {
                openWindow(url);
                markPopped(active.id, url);
              }}
            />
          ) : (
            <iframe
              key={active.id + ":" + frameKey}
              src={url}
              title={"Browser: " + hostOf(url)}
              onLoad={() => setLoading(false)}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock"
              allow="fullscreen; autoplay; clipboard-write; gamepad"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
        </div>
      </div>
    </>
  );
}
