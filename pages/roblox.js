import Head from "next/head";
import { useEffect, useState } from "react";
import Icon from "../components/Icon";
import { ROBLOX_EXPERIENCES } from "../data/roblox-experiences";
import { useLikes } from "../lib/useLikes";
import styles from "../styles/Roblox.module.css";

const ROBLOX_ORIGIN = "https://www.roblox.com";
const CHARTS_URL = `${ROBLOX_ORIGIN}/charts`;
const WEB_PLAY_HELP = "https://en.help.roblox.com/hc/en-us/articles/56268653893524-Play-Roblox-in-Your-Web-Browser-Web-Play-Beta";
const PLACE_ID = /^[1-9]\d{0,19}$/;
const FILTERS = ["All", "Saved", ...new Set(ROBLOX_EXPERIENCES.map((game) => game.genre))];
const FEATURED_BY_PLACE = new Map(ROBLOX_EXPERIENCES.map((game) => [game.placeId, game]));
const COMPACT_NUMBER = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

function experienceUrl(placeId) {
  return `${ROBLOX_ORIGIN}/games/${placeId}`;
}

function joinUrl(placeId) {
  return `${ROBLOX_ORIGIN}/games/start?placeId=${placeId}`;
}

function useExperiences({ query = "", savedIds = "", enabled = true, refresh = 0 } = {}) {
  const [response, setResponse] = useState(null);
  const key = JSON.stringify([query, savedIds, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const params = [];
    if (savedIds) {
      const ids = savedIds.split(",");
      for (let index = 0; index < ids.length; index += 24) {
        params.push(new URLSearchParams({ ids: ids.slice(index, index + 24).join(",") }));
      }
    } else {
      params.push(new URLSearchParams(query ? { q: query } : {}));
    }

    async function load() {
      const requests = await Promise.allSettled(params.map(async (searchParams) => {
        const result = await fetch(`/api/roblox/experiences?${searchParams}`, { signal: controller.signal });
        if (!result.ok) throw new Error("Roblox experiences unavailable");
        const { experiences } = await result.json();
        if (!Array.isArray(experiences)) throw new Error("Invalid Roblox experiences response");
        return experiences;
      }));
      if (controller.signal.aborted) return;
      setResponse({
        key,
        games: requests.flatMap((result) => result.status === "fulfilled" ? result.value : []),
        failed: requests.some((result) => result.status === "rejected"),
      });
    }

    load();
    return () => controller.abort();
  }, [enabled, key, query, savedIds]);

  return enabled && response?.key === key ? response : null;
}

function displayedGame(game) {
  const featured = FEATURED_BY_PLACE.get(game.placeId);
  return {
    ...featured,
    ...game,
    key: featured?.key ?? `roblox:${game.placeId}:${game.universeId}`,
    hue: featured?.hue ?? game.universeId % 360,
  };
}

function readPlaceId(input) {
  const value = input.trim();
  if (PLACE_ID.test(value)) return value;

  try {
    const hasBareHost = /^(?:www\.)?roblox\.com\//i.test(value);
    const url = new URL(hasBareHost ? `https://${value}` : value);
    if (
      url.protocol !== "https:" || url.port || url.username || url.password ||
      (url.hostname !== "www.roblox.com" && url.hostname !== "roblox.com")
    ) return null;
    const match = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/([1-9]\d{0,19})(?:\/[^/]*)?\/?$/i);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function RobloxLink({ children, href, ...props }) {
  return <a {...props} href={href} rel="noopener noreferrer" target="_blank">{children}</a>;
}

function Artwork({ game, src, featured = false }) {
  const [failedSrc, setFailedSrc] = useState(null);
  return (
    <span className={styles.artwork} style={{ "--art-hue": game.hue }} aria-hidden="true">
      <Icon name="games" size={52} />
      {src && src !== failedSrc && (
        <img
          src={src}
          alt=""
          loading={featured ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src)}
        />
      )}
    </span>
  );
}

function ExperienceStats({ game }) {
  const metrics = [
    { label: "Playing", value: game.playing },
    { label: "Visits", value: game.visits },
    { label: "Favorites", value: game.favorites },
    { label: "Rating", value: game.approval },
  ].filter(({ value }) => Number.isFinite(value));
  if (!metrics.length) return null;

  return (
    <dl className={styles.stats}>
      {metrics.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd title={label === "Rating" ? `${value}%` : value.toLocaleString("en")}>
            {label === "Rating" ? `${value}%` : COMPACT_NUMBER.format(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ExperienceCard({ game, saved, onSave }) {
  return (
    <li className={styles.card}>
      <RobloxLink href={experienceUrl(game.placeId)} aria-label={`View ${game.title} on Roblox`} className={styles.cardLink}>
        <Artwork game={game} src={game.thumbnail} />
      </RobloxLink>
      <div className={styles.cardInfo}>
        <h3>{game.title}</h3>
        <p>{[game.creator, game.genre].filter(Boolean).join(" · ")}</p>
        <ExperienceStats game={game} />
        <div className={styles.cardActions}>
          <RobloxLink href={joinUrl(game.placeId)} aria-label={`Join ${game.title} in Roblox`} className="hub-pill-btn is-primary">
            <Icon name="play" size={15} /> Join
          </RobloxLink>
          <RobloxLink href={experienceUrl(game.placeId)} aria-label={`Web Play for ${game.title}`} className="hub-pill-btn">
            Web Play <Icon name="external" size={13} />
          </RobloxLink>
        </div>
      </div>
      <button
        type="button"
        className={styles.save}
        aria-label={`Save ${game.title}`}
        aria-pressed={saved}
        onClick={() => onSave(game)}
      >
        <Icon name={saved ? "heartFill" : "heart"} size={20} />
      </button>
    </li>
  );
}

function LinkLauncher() {
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState(false);

  function launch(event) {
    event.preventDefault();
    const placeId = readPlaceId(input);
    setInvalid(!placeId);
    if (placeId) window.open(joinUrl(placeId), "_blank", "noopener,noreferrer");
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
        <button type="submit" className="hub-pill-btn is-primary">
          Join in Roblox <Icon name="external" size={15} />
        </button>
        {invalid && <p id="roblox-link-error" role="alert">Enter a place ID or a link starting with https://www.roblox.com/games/.</p>}
      </form>
    </section>
  );
}

export default function RobloxPage() {
  const [likes, toggleLike] = useLikes();
  const [filter, setFilter] = useState("All");
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);

  const savedIds = [...new Set(likes.flatMap((key) => {
    const match = typeof key === "string" && key.match(/^roblox:[1-9]\d*:([1-9]\d*)$/);
    return match ? [match[1]] : [];
  }))].join(",");
  const featuredResponse = useExperiences();
  const searchResponse = useExperiences({ query, enabled: Boolean(query), refresh });
  const savedResponse = useExperiences({ savedIds, enabled: filter === "Saved" && Boolean(savedIds) });

  const refreshedFeatured = new Map(featuredResponse?.games.map((game) => [game.placeId, game]));
  const featured = ROBLOX_EXPERIENCES.map((game) => displayedGame(refreshedFeatured.get(game.placeId) ?? game));
  const [spotlight] = featured;
  const searchPending = Boolean(query && !searchResponse);
  const savedPending = Boolean(filter === "Saved" && savedIds && !savedResponse);
  const searchFailed = Boolean(searchResponse?.failed);
  const savedFailed = Boolean(filter === "Saved" && savedResponse?.failed);
  const filters = query ? ["All", "Saved"] : FILTERS;
  const experiences = query ? (searchResponse?.games ?? []).map(displayedGame)
    : filter === "Saved" ? [...featured, ...(savedResponse?.games ?? []).map(displayedGame)].filter((game) => likes.includes(game.key))
    : featured.filter((game) => filter === "All" || game.genre === filter);
  const robloxSearch = `${ROBLOX_ORIGIN}/discover/?${new URLSearchParams({ Keyword: query })}`;

  function clearSearch() {
    setSearchInput("");
    setQuery("");
  }

  function submitSearch(event) {
    event.preventDefault();
    setFilter("All");
    setQuery(searchInput.trim());
    setRefresh((previous) => previous + 1);
  }

  return (
    <>
      <Head>
        <title>Roblox - DigitBox</title>
        <meta name="description" content="Search Roblox experiences, check player stats, save favorites, and launch games from DigitBox." />
      </Head>
      <div className={`hub-page ${styles.page}`}>
        <section className={styles.hero} aria-labelledby="roblox-title">
          <div className={styles.heroCopy}>
            <h1 id="roblox-title">Roblox</h1>
            <p>Search experiences, check player counts, and launch a game from DigitBox.</p>
            <div className={styles.heroActions}>
              <a href="#roblox-catalog-title" className="hub-pill-btn is-primary">
                <Icon name="search" size={16} /> Find a game
              </a>
              <a href="#roblox-launcher-title" className="hub-pill-btn">Join by link</a>
            </div>
          </div>
          <RobloxLink href={experienceUrl(spotlight.placeId)} className={styles.spotlight}>
            <Artwork game={spotlight} src={spotlight.thumbnail} featured />
            <span className={styles.spotlightCaption}>
              <span>
                <small>Featured experience</small>
                <strong>{spotlight.title}</strong>
              </span>
              <span className={styles.spotlightAction} aria-hidden="true"><Icon name="external" size={20} /></span>
            </span>
          </RobloxLink>
        </section>

        <div className={styles.webPlay}>
          <span className={styles.webPlayIcon}><Icon name="globe" size={22} /></span>
          <p><strong>Join</strong> opens Roblox’s app launcher. For browser gameplay, open <strong>Web Play</strong> and choose <strong>Play in browser</strong> if it’s available for your account and device.</p>
          <RobloxLink href={WEB_PLAY_HELP}>Web Play help <Icon name="external" size={14} /></RobloxLink>
        </div>

        <section className={styles.catalog} aria-labelledby="roblox-catalog-title">
          <div className={styles.catalogHeader}>
            <div>
              <h2 id="roblox-catalog-title">{query ? "Search results" : "Explore experiences"}</h2>
              <p aria-live="polite">
                {searchPending ? "Searching Roblox…" : searchFailed ? "Roblox search is temporarily unavailable" :
                  savedPending ? "Loading saved experiences…" : `${experiences.length} ${experiences.length === 1 ? "experience" : "experiences"}`}
              </p>
            </div>
            <form className={styles.searchForm} role="search" aria-label="Roblox experience catalog" onSubmit={submitSearch}>
              <div className={styles.search}>
                <Icon name="search" size={19} />
                <label className="sr-only" htmlFor="roblox-search">Search Roblox experiences</label>
                <input
                  id="roblox-search"
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search Roblox experiences"
                  maxLength={80}
                />
              </div>
              <button className="hub-pill-btn is-primary" type="submit">Search</button>
            </form>
          </div>
          <div className={styles.catalogActions}>
            <div className={styles.filters} role="group" aria-label="Filter Roblox experiences">
              {filters.map((label) => (
                <button
                  key={label}
                  type="button"
                  className={`hub-chip${filter === label ? " is-active" : ""}`}
                  aria-pressed={filter === label}
                  onClick={() => {
                    setFilter(label);
                    if (label === "Saved") clearSearch();
                  }}
                >
                  {label === "Saved" && <Icon name="heart" size={15} />}
                  {label}
                </button>
              ))}
            </div>
            {query ? (
              <button className="hub-pill-btn" type="button" onClick={clearSearch}>Clear search</button>
            ) : (
              <RobloxLink className={styles.chartsLink} href={CHARTS_URL}>Roblox charts <Icon name="external" size={14} /></RobloxLink>
            )}
          </div>
          {savedFailed && <p className={styles.status} role="status">Some saved experiences are temporarily unavailable.</p>}
          {experiences.length > 0 && (
            <ul className={styles.grid}>
              {experiences.map((game) => (
                <ExperienceCard key={game.key} game={game} saved={likes.includes(game.key)} onSave={toggleLike} />
              ))}
            </ul>
          )}
          {!experiences.length && !searchPending && !savedPending && !savedFailed && (
            <div className="hub-empty">
              <Icon name={query ? "search" : "heart"} />
              <h3>{searchFailed ? "Search unavailable" : query ? "No matching experiences" : "No saved experiences yet"}</h3>
              {query ? (
                <RobloxLink href={robloxSearch} className="hub-pill-btn">Search on Roblox</RobloxLink>
              ) : (
                <p>Choose the heart on an experience to save it here.</p>
              )}
            </div>
          )}
        </section>
        <LinkLauncher />
      </div>
    </>
  );
}
