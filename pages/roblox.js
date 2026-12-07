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
const [SPOTLIGHT] = ROBLOX_EXPERIENCES;
const FILTERS = ["All", "Saved", ...new Set(ROBLOX_EXPERIENCES.map((game) => game.genre))];

function experienceUrl(placeId) {
  return `${ROBLOX_ORIGIN}/games/${placeId}`;
}

// The self-hosted Webblox player on DigitBox's own subdomain.
function digitboxUrl(playerOrigin, placeId) {
  return `${playerOrigin}/blox/?placeId=${placeId}`;
}

const formatCount = (n) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function PlayButtons({ game, playerOrigin }) {
  return (
    <div className={styles.cardButtons}>
      <RobloxLink href={experienceUrl(game.placeId)} className={styles.playButton} aria-label={`Play ${game.title} on Roblox`}>
        <Icon name="play" size={14} /> Play
      </RobloxLink>
      {playerOrigin && (
        <RobloxLink href={digitboxUrl(playerOrigin, game.placeId)} className={styles.digitboxButton} aria-label={`Play ${game.title} in DigitBox`}>
          Play in DigitBox
        </RobloxLink>
      )}
    </div>
  );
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

function ExperienceCard({ game, thumbnail, saved, onSave, playerOrigin }) {
  const detail = game.creator || (Number.isFinite(game.playing) ? `${formatCount(game.playing)} playing` : "");
  return (
    <li className={styles.card}>
      <RobloxLink href={experienceUrl(game.placeId)} className={styles.cardLink}>
        <Artwork game={game} src={thumbnail} />
        <div className={styles.cardInfo}>
          <h3>{game.title}</h3>
          {detail && <p>{detail}</p>}
          {game.genre && <p>{game.genre}</p>}
        </div>
      </RobloxLink>
      <PlayButtons game={game} playerOrigin={playerOrigin} />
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

function LinkLauncher({ playerOrigin }) {
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState(false);

  function launch(event) {
    event.preventDefault();
    const placeId = readPlaceId(input);
    setInvalid(!placeId);
    if (!placeId) return;
    const inDigitbox = playerOrigin && event.nativeEvent?.submitter?.value === "digitbox";
    window.open(inDigitbox ? digitboxUrl(playerOrigin, placeId) : experienceUrl(placeId), "_blank", "noopener,noreferrer");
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
          <button type="submit" value="roblox" className="hub-pill-btn is-primary">
            Play <Icon name="external" size={15} />
          </button>
          {playerOrigin && (
            <button type="submit" value="digitbox" className="hub-pill-btn">
              Play in DigitBox
            </button>
          )}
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
  const [thumbnails, setThumbnails] = useState({});
  const [popular, setPopular] = useState([]);
  const [popularState, setPopularState] = useState("loading");
  const [playerOrigin, setPlayerOrigin] = useState(null);

  useEffect(() => {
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
    async function loadPopular() {
      try {
        const response = await fetch("/api/roblox/popular", { signal: controller.signal });
        const result = response.ok ? await response.json() : null;
        if (controller.signal.aborted) return;
        const games = Array.isArray(result?.games) ? result.games : [];
        setPopular(games.map((game) => ({ ...game, key: `roblox:${game.placeId}`, hue: Number(game.universeId) % 360 })));
        setPlayerOrigin(typeof result?.playerOrigin === "string" ? result.playerOrigin : null);
        setPopularState(games.length ? "ready" : "empty");
      } catch {
        if (!controller.signal.aborted) setPopularState("empty");
      }
    }
    loadThumbnails();
    loadPopular();
    return () => controller.abort();
  }, []);

  const query = search.trim().toLowerCase();
  const words = query ? query.split(/\s+/) : [];
  const robloxSearch = `${ROBLOX_ORIGIN}/discover/?${new URLSearchParams({ Keyword: search.trim() })}`;
  // Saved games can come from either list.
  const savedPool = [...ROBLOX_EXPERIENCES, ...popular.filter((game) => !ROBLOX_EXPERIENCES.some((c) => String(c.placeId) === game.placeId))];
  const experiences = (filter === "Saved" ? savedPool : ROBLOX_EXPERIENCES).filter((game) => {
    const matchesFilter = filter === "All" || (filter === "Saved" ? likes.includes(game.key) : game.genre === filter);
    const searchable = `${game.title} ${game.creator} ${game.genre} ${game.placeId}`.toLowerCase();
    return matchesFilter && words.every((word) => searchable.includes(word));
  });

  return (
    <>
      <Head>
        <title>Roblox - DigitBox</title>
        <meta name="description" content="Browse and save Roblox experiences in DigitBox, then open them on Roblox to play." />
      </Head>
      <div className={`hub-page ${styles.page}`}>
        <section className={styles.hero} aria-labelledby="roblox-title">
          <div className={styles.heroCopy}>
            <h1 id="roblox-title">Roblox</h1>
            <p>Find your next experience, save your favorites, and play on Roblox{playerOrigin ? " or right here in DigitBox" : ""}.</p>
            <RobloxLink href={CHARTS_URL} className="hub-pill-btn is-primary">
              Browse Roblox charts <Icon name="external" size={16} />
            </RobloxLink>
          </div>
          <RobloxLink href={experienceUrl(SPOTLIGHT.placeId)} className={styles.spotlight}>
            <Artwork game={SPOTLIGHT} src={thumbnails[SPOTLIGHT.universeId]} featured />
            <span className={styles.spotlightCaption}>
              <span>
                <small>Featured experience</small>
                <strong>{SPOTLIGHT.title}</strong>
              </span>
              <span className={styles.spotlightAction} aria-hidden="true"><Icon name="external" size={20} /></span>
            </span>
          </RobloxLink>
        </section>

        <div className={styles.webPlay}>
          <span className={styles.webPlayIcon}><Icon name="globe" size={22} /></span>
          <p><strong>Play in your browser.</strong> If Web Play is available for your Roblox account and device, choose <strong>Play in browser</strong> on the experience’s Roblox page.</p>
          <RobloxLink href={WEB_PLAY_HELP}>Web Play help <Icon name="external" size={14} /></RobloxLink>
        </div>

        {!query && popularState !== "empty" && (
          <section className={styles.catalog} aria-labelledby="roblox-popular-title" aria-busy={popularState === "loading"}>
            <div className={styles.catalogHeader}>
              <div>
                <h2 id="roblox-popular-title">Popular right now</h2>
                <p>{popularState === "loading" ? "Loading the most-played experiences…" : "The most-played experiences on Roblox, updated every 15 minutes."}</p>
              </div>
            </div>
            {popularState === "ready" && (
              <ul className={styles.grid}>
                {popular.map((game) => (
                  <ExperienceCard
                    key={game.key}
                    game={game}
                    thumbnail={game.thumbnail}
                    saved={likes.includes(game.key)}
                    onSave={toggleLike}
                    playerOrigin={playerOrigin}
                  />
                ))}
              </ul>
            )}
          </section>
        )}

        <section className={styles.catalog} aria-labelledby="roblox-catalog-title">
          <div className={styles.catalogHeader}>
            <div>
              <h2 id="roblox-catalog-title">Explore experiences</h2>
              <p aria-live="polite">{experiences.length} {experiences.length === 1 ? "experience" : "experiences"}</p>
            </div>
            <div className={styles.search} role="search" aria-label="Roblox experience catalog">
              <Icon name="search" size={19} />
              <label className="sr-only" htmlFor="roblox-search">Search Roblox experiences</label>
              <input
                id="roblox-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by title or genre"
                maxLength={100}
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
          {experiences.length ? (
            <ul className={styles.grid}>
              {experiences.map((game) => (
                <ExperienceCard
                  key={game.key}
                  game={game}
                  thumbnail={game.thumbnail ?? thumbnails[game.universeId]}
                  saved={likes.includes(game.key)}
                  onSave={toggleLike}
                  playerOrigin={playerOrigin}
                />
              ))}
            </ul>
          ) : (
            <div className="hub-empty">
              <Icon name={query ? "search" : "heart"} />
              <h3>{query ? "No matching experiences" : "No saved experiences yet"}</h3>
              {query ? (
                <div className={styles.emptyActions}>
                  <button className="hub-pill-btn" type="button" onClick={() => setSearch("")}>Clear search</button>
                  <RobloxLink href={robloxSearch} className="hub-pill-btn">
                    Search on Roblox
                  </RobloxLink>
                </div>
              ) : (
                <p>Choose the heart on an experience to save it here.</p>
              )}
            </div>
          )}
        </section>
        <LinkLauncher playerOrigin={playerOrigin} />
      </div>
    </>
  );
}
