import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import Icon from "../../components/Icon";
import { ROBLOX_EXPERIENCES } from "../../data/roblox-experiences";
import {
  gamePageUrl,
  playLocalUrl,
  playOnRobloxUrl,
  readPlaceId,
  readSavedGames,
  rememberSavedGame,
} from "../../lib/robloxLinks";
import { useLikes } from "../../lib/useLikes";
import { Artwork, Cards, ExternalLink, PlayButtons, useRobloxSearch, withKey } from "../../components/RobloxParts";
import styles from "../../styles/Roblox.module.css";

const WEB_PLAY_HELP = "https://en.help.roblox.com/hc/en-us/articles/56268653893524-Play-Roblox-in-Your-Web-Browser-Web-Play-Beta";
const [SPOTLIGHT] = ROBLOX_EXPERIENCES;
const FILTERS = ["All", "Saved", ...new Set(ROBLOX_EXPERIENCES.map((game) => game.genre))];

function LinkLauncher() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState(false);

  function launch(event) {
    event.preventDefault();
    const placeId = readPlaceId(input);
    setInvalid(!placeId);
    if (!placeId) return;
    const choice = event.nativeEvent?.submitter?.value;
    if (choice === "roblox") window.open(playOnRobloxUrl(placeId), "_blank", "noopener,noreferrer");
    else if (choice === "local") window.location.assign(playLocalUrl(placeId));
    else router.push(gamePageUrl(placeId));
  }

  return (
    <section className={styles.launcher} aria-labelledby="roblox-launcher-title">
      <div>
        <h2 id="roblox-launcher-title">Have an experience link?</h2>
        <p id="roblox-link-help">Paste a public Roblox experience URL or enter its place ID.</p>
      </div>
      <form onSubmit={launch} className={styles.launchForm}>
        <label className="sr-only" htmlFor="roblox-link">Roblox experience URL or place ID</label>
        <input
          id="roblox-link"
          type="text"
          value={input}
          placeholder="roblox.com/games/… or place ID"
          onChange={(event) => {
            setInput(event.target.value);
            setInvalid(false);
          }}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "roblox-link-help roblox-link-error" : "roblox-link-help"}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={512}
        />
        <div className={styles.launchButtons}>
          <button type="submit" value="stats" className="hub-pill-btn is-primary">Stats</button>
          <button type="submit" value="roblox" className="hub-pill-btn">
            <Icon name="play" size={14} /> Play
          </button>
          <button type="submit" value="local" className="hub-pill-btn">Local</button>
        </div>
        {invalid && <p id="roblox-link-error" role="alert">Enter a place ID or a link starting with https://www.roblox.com/games/.</p>}
      </form>
    </section>
  );
}

export default function RobloxPage() {
  const [likes, toggleLike] = useLikes();
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const router = useRouter();
  // The site search's "Open Roblox" link carries the words over (?q=).
  useEffect(() => {
    if (router.isReady && typeof router.query.q === "string") setSearch(router.query.q.slice(0, 80));
  }, [router.isReady, router.query.q]);
  const [thumbnails, setThumbnails] = useState({});
  const [rows, setRows] = useState([]);
  const [rowsState, setRowsState] = useState("loading");
  const [savedGames, setSavedGames] = useState([]);
  const [results, loadMoreResults] = useRobloxSearch(search);

  useEffect(() => {
    setSavedGames(readSavedGames());
    const controller = new AbortController();
    async function loadThumbnails() {
      try {
        const response = await fetch("/api/roblox/thumbnails", { signal: controller.signal });
        if (response.ok) {
          const result = await response.json();
          if (!controller.signal.aborted && result.thumbnails) setThumbnails(result.thumbnails);
        }
      } catch {
        // The catalog remains usable with placeholder artwork.
      }
    }
    async function loadRows() {
      try {
        const response = await fetch("/api/roblox/home", { signal: controller.signal });
        const result = response.ok ? await response.json() : null;
        if (controller.signal.aborted) return;
        const lists = Array.isArray(result?.rows) ? result.rows.map((row) => ({ ...row, games: row.games.map(withKey) })) : [];
        setRows(lists);
        setRowsState(lists.length ? "ready" : "empty");
      } catch {
        if (!controller.signal.aborted) setRowsState("empty");
      }
    }
    loadThumbnails();
    loadRows();
    return () => controller.abort();
  }, []);

  function save(game) {
    if (!likes.includes(game.key)) {
      rememberSavedGame(game);
      setSavedGames(readSavedGames());
    }
    toggleLike(game);
  }

  const query = search.trim().toLowerCase();
  const words = query ? query.split(/\s+/) : [];
  const linkedPlace = readPlaceId(search);
  // Saved games can come from any list on the page, or from a game page.
  const savedPool = [];
  for (const game of [...ROBLOX_EXPERIENCES, ...rows.flatMap((row) => row.games), ...savedGames.map(withKey)]) {
    if (!savedPool.some((seen) => seen.key === game.key)) savedPool.push(game);
  }
  const experiences = (filter === "Saved" ? savedPool : ROBLOX_EXPERIENCES).filter((game) => {
    const matchesFilter = filter === "All" || (filter === "Saved" ? likes.includes(game.key) : game.genre === filter);
    const searchable = `${game.title} ${game.creator || ""} ${game.genre} ${game.placeId}`.toLowerCase();
    return matchesFilter && words.every((word) => searchable.includes(word));
  });
  const cardProps = { thumbnails, likes, onSave: save };

  return (
    <>
      <Head>
        <title>Roblox - DigitBox</title>
        <meta name="description" content="Find popular Roblox experiences, search every game, see live stats, and play on Roblox or right in DigitBox." />
      </Head>
      <div className={`hub-page ${styles.page}`}>
        <section className={styles.hero} aria-labelledby="roblox-title">
          <div className={styles.heroCopy}>
            <h1 id="roblox-title">Roblox</h1>
            <p>Find your next experience, see its stats, save your favorites, and play on Roblox or locally right in DigitBox.</p>
            <PlayButtons game={SPOTLIGHT} large />
          </div>
          <Link href={gamePageUrl(SPOTLIGHT.placeId)} className={styles.spotlight}>
            <Artwork game={SPOTLIGHT} src={thumbnails[SPOTLIGHT.universeId]} featured />
            <span className={styles.spotlightCaption}>
              <span>
                <small>Featured experience</small>
                <strong>{SPOTLIGHT.title}</strong>
              </span>
              <span className={styles.spotlightAction} aria-hidden="true"><Icon name="chevron" size={20} /></span>
            </span>
          </Link>
        </section>

        <div className={styles.webPlay}>
          <span className={styles.webPlayIcon}><Icon name="globe" size={22} /></span>
          <p><strong>Two ways to play.</strong> <strong>▶ Play</strong> opens Roblox’s own web player. <strong>Local</strong> runs the game in DigitBox’s player; you sign in there with your own Roblox account.</p>
          <ExternalLink href={WEB_PLAY_HELP}>Web Play help <Icon name="external" size={14} /></ExternalLink>
        </div>

        {!query && rowsState !== "empty" && (rowsState === "loading" ? (
          <section className={styles.catalog} aria-busy="true">
            <div className={styles.catalogHeader}><div><h2>Popular right now</h2><p>Loading the most-played experiences…</p></div></div>
          </section>
        ) : rows.map((row) => (
          <section key={row.id} className={styles.catalog} aria-labelledby={`roblox-${row.id}`}>
            <div className={styles.catalogHeader}>
              <div>
                <h2 id={`roblox-${row.id}`}>{row.title}</h2>
                <p>From Roblox, updated every few minutes</p>
              </div>
            </div>
            <Cards games={row.games} row {...cardProps} />
          </section>
        )))}

        <section className={styles.catalog} aria-labelledby="roblox-catalog-title">
          <div className={styles.catalogHeader}>
            <div>
              <h2 id="roblox-catalog-title">Explore experiences</h2>
              <p aria-live="polite">
                {query ? `${experiences.length} on DigitBox's list` : `${experiences.length} ${experiences.length === 1 ? "experience" : "experiences"}`}
              </p>
            </div>
            <div className={styles.search} role="search" aria-label="Search Roblox experiences">
              <Icon name="search" size={19} />
              <label className="sr-only" htmlFor="roblox-search">Search all Roblox experiences</label>
              <input
                id="roblox-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search all of Roblox, or paste a link"
                maxLength={200}
              />
            </div>
          </div>
          <div className={styles.filters} role="group" aria-label="Filter Roblox experiences">
            {FILTERS.map((label) => (
              <button
                key={label}
                type="button"
                className={`hub-chip${filter === label ? " is-active" : ""}`}
                aria-pressed={filter === label}
                onClick={() => setFilter(label)}
              >
                {label === "Saved" && <Icon name="heart" size={15} />}
                {label}
              </button>
            ))}
          </div>
          {linkedPlace && (
            <p className={styles.linkHint}>
              That looks like a Roblox game. <Link href={gamePageUrl(linkedPlace)}>See its stats and play it →</Link>
            </p>
          )}
          {experiences.length ? (
            <Cards games={experiences} {...cardProps} />
          ) : !query ? (
            <div className="hub-empty">
              <Icon name="heart" />
              <h3>No saved experiences yet</h3>
              <p>Choose the heart on an experience to save it here.</p>
            </div>
          ) : null}
        </section>

        {query && !linkedPlace && results.status !== "idle" && (
          <section className={styles.catalog} aria-labelledby="roblox-results-title" aria-busy={results.status === "loading"}>
            <div className={styles.catalogHeader}>
              <div>
                <h2 id="roblox-results-title">Results from Roblox</h2>
                <p aria-live="polite">
                  {results.status === "loading" ? "Searching…" : results.status === "error" ? "Roblox search isn't answering right now." : `${results.games.length} all-ages experiences for “${results.query}”`}
                </p>
              </div>
            </div>
            {results.games.length > 0 && <Cards games={results.games} {...cardProps} />}
            {results.status !== "loading" && results.status !== "error" && !results.games.length && (
              <div className="hub-empty">
                <Icon name="search" />
                <h3>No matching experiences</h3>
                <p>Try another word. Only experiences rated for all ages are shown.</p>
              </div>
            )}
            {results.next && (
              <div className={styles.more}>
                <button type="button" className="hub-pill-btn" onClick={loadMoreResults} disabled={results.status === "more"}>
                  {results.status === "more" ? "Loading…" : "Show more"}
                </button>
              </div>
            )}
          </section>
        )}

        <LinkLauncher />
      </div>
    </>
  );
}
