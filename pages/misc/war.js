import Head from "next/head";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../../components/Icon";
import BlackHole, { BLACKHOLE_MODES } from "../../components/BlackHole";

const PULSE_COLOR = { aerospace: [0.37, 0.78, 1.0], quasoria: [0.73, 0.55, 1.0] };
const MODE_LABEL = { auto: "Auto", ultra: "Ultra", high: "High", eco: "Eco" };

// Eases a displayed number toward its target.
function useCountUp(value, ms = 900) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now) => {
      const k = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const v = a + (value - a) * e;
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

function Share({ value, ready }) {
  const shown = useCountUp(ready ? value : 0);
  return <strong>{ready ? Math.round(shown) + "%" : "–"}</strong>;
}

// Two separate Eaglercraft clients from two separate makers. Each card links
// to the client's own site; votes are stored by /api/war.
const SIDES = [
  {
    id: "aerospace",
    name: "Aerospace",
    by: "MilkdromedaStudios",
    base: "Eaglercraft 26.3",
    pitch: "Rockets and five new worlds, in a launcher with hundreds of builds, shaders and servers.",
    play: "https://milkdromedastudios.github.io/all-of-eaglercraft/",
    playLabel: "Open AerospaceLauncher",
    source: "https://github.com/MilkdromedaStudios/all-of-eaglercraft",
  },
  {
    id: "quasoria",
    name: "Quasoria",
    by: "QuasoriaClient",
    base: "Eaglercraft 26.2",
    pitch: "A client with Fabric .jar mods and Lua mods, in Chromium and Zeus editions.",
    play: "https://quasoriaclient.github.io/Quasoria-Client/",
    playLabel: "Play Quasoria Client",
    source: "https://github.com/QuasoriaClient/Quasoria-Client",
  },
];

function percent(count, total) {
  return total ? Math.round((count / total) * 100) : 0;
}

export default function WarPage() {
  const [results, setResults] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [sending, setSending] = useState("");
  const [stats, setStats] = useState(null);
  const hole = useRef(null);
  const onStats = useCallback((next) => setStats(next), []);

  useEffect(() => {
    let live = true;
    fetch("/api/war", { credentials: "same-origin" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) throw new Error(data.error || "Results are unavailable right now.");
        setResults(data);
        setStatus("ready");
      })
      .catch((err) => {
        if (!live) return;
        setError(err.message);
        setStatus("error");
      });
    return () => { live = false; };
  }, []);

  async function vote(choice) {
    setSending(choice);
    setError("");
    try {
      const res = await fetch("/api/war", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Your vote didn't go through. Try again.");
      setResults(data);
      setStatus("ready");
      if (hole.current) hole.current.pulse(PULSE_COLOR[choice]);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending("");
    }
  }

  const total = results ? results.total : 0;
  const mine = results ? results.mine : null;
  const leader = results && results.aerospace !== results.quasoria
    ? (results.aerospace > results.quasoria ? "aerospace" : "quasoria")
    : null;

  return (
    <>
      <Head>
        <title>Aerospace vs Quasoria · DigitBox</title>
        <meta name="description" content="Two Eaglercraft clients, two makers. Try both and vote for your favourite." />
      </Head>
      <BlackHole ref={hole} onStats={onStats} />
      <div className="hub-page misc-page war-page">
        <div className="war-topline">
          <Link className="war-back" href="/misc"><Icon name="back" size={16} />Apps</Link>
          <div className="war-render">
            <span className="war-render-stats">
              {stats ? `RAY-TRACED LIVE · ${stats.width}×${stats.height} · ${stats.steps} STEPS${stats.fps ? " · " + stats.fps + " FPS" : ""}` : "RAY-TRACED LIVE"}
            </span>
            <label className="war-render-mode">
              <span>Render</span>
              <select
                value={stats ? stats.mode : "auto"}
                onChange={(e) => hole.current && hole.current.setMode(e.target.value)}
                aria-label="Black hole render quality"
              >
                {BLACKHOLE_MODES.map((m) => (
                  <option key={m} value={m}>{m === "auto" && stats && stats.mode === "auto" ? "Auto · " + stats.quality : MODE_LABEL[m]}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <header className="war-hero">
          <span className="hub-kicker">DIGITBOX / MISC / WAR</span>
          <h1>Aerospace <span>vs</span> Quasoria</h1>
          <p>Two Eaglercraft clients from two different makers. Try them both on their own sites, then vote for the one you'd rather play.</p>
          <span className="war-hero-caption">Schwarzschild black hole · light bent in real time on your GPU</span>
        </header>

        <section className="war-sides" aria-label="The two clients">
          {SIDES.map((side) => {
            const count = results ? results[side.id] : 0;
            const share = percent(count, total);
            const picked = mine === side.id;
            return (
              <article className={"war-side war-side-" + side.id + (picked ? " is-picked" : "")} key={side.id}>
                <div className="war-side-top">
                  <span className="war-side-base">{side.base}</span>
                  {leader === side.id && <span className="war-side-lead">Leading</span>}
                </div>
                <h2>{side.name}</h2>
                <span className="war-side-by">by {side.by}</span>
                <p>{side.pitch}</p>
                <div className="war-side-links">
                  <a className="war-play" href={side.play} target="_blank" rel="noopener noreferrer">
                    {side.playLabel}<Icon name="external" size={15} />
                  </a>
                  <a className="war-source" href={side.source} target="_blank" rel="noopener noreferrer">Source</a>
                </div>
                <button
                  type="button"
                  className="war-vote"
                  onClick={() => vote(side.id)}
                  disabled={Boolean(sending) || status === "loading" || picked}
                  aria-pressed={picked}
                >
                  {picked ? <><Icon name="check" size={16} />Your vote</> : sending === side.id ? "Voting…" : "Vote " + side.name}
                </button>
                <div className="war-count" aria-live="polite">
                  <Share value={share} ready={status === "ready"} />
                  <span>{status === "ready" ? count.toLocaleString() + (count === 1 ? " vote" : " votes") : " "}</span>
                </div>
              </article>
            );
          })}
        </section>

        <section className="war-meter" aria-label="Results">
          <div className="war-bar" role="img" aria-label={results ? `Aerospace ${percent(results.aerospace, total)}%, Quasoria ${percent(results.quasoria, total)}%` : "No results yet"}>
            <span className="war-bar-aerospace" style={{ flexGrow: results && total ? results.aerospace : 1 }} />
            <span className="war-bar-quasoria" style={{ flexGrow: results && total ? results.quasoria : 1 }} />
          </div>
          <p className="war-meta">
            {status === "loading" && "Loading results…"}
            {status === "ready" && (total ? total.toLocaleString() + (total === 1 ? " vote" : " votes") + " so far" : "No votes yet. Be the first.")}
            {status === "ready" && mine && " · You can change your vote any time."}
            {status === "error" && !results && "Results are unavailable right now."}
          </p>
          {error && <p className="war-error" role="alert">{error}</p>}
        </section>
      </div>
    </>
  );
}
