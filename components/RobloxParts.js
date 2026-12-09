import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "./Icon";
import { artSrc, gamePageUrl, playLocalUrl, playOnRobloxUrl, readPlaceId, robloxKey } from "../lib/robloxLinks";
import styles from "../styles/Roblox.module.css";

// Shared by digitbox.dev/roblox, its game pages and the site search.

export function ExternalLink({ children, href, ...props }) {
  return <a {...props} href={href} rel="noopener noreferrer" target="_blank">{children}</a>;
}

// ▶ Play opens Roblox's web player; Local plays in DigitBox's own player.
export function PlayButtons({ game, large = false }) {
  return (
    <div className={large ? styles.splitLarge : styles.split}>
      <ExternalLink href={playOnRobloxUrl(game.placeId)} className={styles.splitRoblox} aria-label={`Play ${game.title} on Roblox`} title="Play on Roblox">
        <Icon name="play" size={14} /> Play
      </ExternalLink>
      {/* A plain link, not next/link: the player is a separate full page. */}
      <a href={playLocalUrl(game.placeId)} className={styles.splitLocal} aria-label={`Play ${game.title} in DigitBox (Local)`} title="Play in DigitBox (Local)">
        {large ? "Play in DigitBox (Local)" : "Local"}
      </a>
    </div>
  );
}

export function Artwork({ game, src: robloxUrl, featured = false }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const src = artSrc(robloxUrl);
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

const formatCount = (n) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

// Roblox games from the API get the same key and colour as curated ones.
export const withKey = (game) => ({ ...game, key: robloxKey(game.placeId), hue: Number(String(game.universeId || game.placeId).slice(-6)) % 360 });

function ExperienceCard({ game, thumbnail, saved, onSave }) {
  const detail = [
    Number.isFinite(game.playing) ? `${formatCount(game.playing)} playing` : game.creator,
    Number.isFinite(game.rating) ? `${game.rating}% liked` : "",
  ].filter(Boolean).join(" · ");
  return (
    <li className={styles.card}>
      <Link href={gamePageUrl(game.placeId)} className={styles.cardLink}>
        <Artwork game={game} src={thumbnail} />
        <div className={styles.cardInfo}>
          <h3>{game.title}</h3>
          {detail && <p>{detail}</p>}
          {game.genre && <p>{game.genre}</p>}
        </div>
      </Link>
      <PlayButtons game={game} />
      <button
        type="button"
        className={styles.save}
        aria-label={`Save ${game.title}`}
        aria-pressed={saved}
        onClick={() => onSave({ ...game, thumbnail })}
      >
        <Icon name={saved ? "heartFill" : "heart"} size={20} />
      </button>
    </li>
  );
}

export function Cards({ games, thumbnails = {}, likes, onSave, row = false }) {
  return (
    <ul className={row ? styles.row : styles.grid}>
      {games.map((game) => (
        <ExperienceCard
          key={game.key}
          game={game}
          thumbnail={game.thumbnail ?? thumbnails[game.universeId]}
          saved={likes.includes(game.key)}
          onSave={onSave}
        />
      ))}
    </ul>
  );
}

// Results from all of Roblox for the search box, a moment after typing stops.
export function useRobloxSearch(query) {
  const [state, setState] = useState({ query: "", games: [], next: null, status: "idle" });

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2 || readPlaceId(text)) {
      setState({ query: "", games: [], next: null, status: "idle" });
      return undefined;
    }
    const controller = new AbortController();
    setState((previous) => ({ ...previous, status: "loading" }));
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/roblox/search?${new URLSearchParams({ q: text })}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data?.error);
        setState({ query: text, games: data.games.map(withKey), next: data.next, status: "ready" });
      } catch {
        if (!controller.signal.aborted) setState({ query: text, games: [], next: null, status: "error" });
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  async function loadMore() {
    if (!state.next) return;
    const { query: text, next } = state;
    setState((previous) => ({ ...previous, status: "more" }));
    try {
      const response = await fetch(`/api/roblox/search?${new URLSearchParams({ q: text, page: next })}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error);
      setState((previous) =>
        previous.query !== text ? previous : {
          query: text,
          games: [...previous.games, ...data.games.map(withKey).filter((game) => !previous.games.some((seen) => seen.key === game.key))],
          next: data.next,
          status: "ready",
        }
      );
    } catch {
      setState((previous) => ({ ...previous, status: "ready" }));
    }
  }

  return [state, loadMore];
}
