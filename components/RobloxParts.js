import { useState } from "react";
import Icon from "./Icon";
import { artSrc, playLocalUrl, playOnRobloxUrl } from "../lib/robloxLinks";
import styles from "../styles/Roblox.module.css";

// Shared by digitbox.dev/roblox and its game pages.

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

