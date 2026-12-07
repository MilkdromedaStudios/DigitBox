import Head from "next/head";
import Link from "next/link";
import Icon from "../../../components/Icon";
import { Artwork, PlayButtons } from "../../../components/RobloxParts";
import { cachedJson } from "../../../lib/edgeCache";
import { loadGame, PLACE_ID, RobloxError } from "../../../lib/robloxPlatform.mjs";
import { gamePageUrl, rememberSavedGame, robloxKey } from "../../../lib/robloxLinks";
import { useLikes } from "../../../lib/useLikes";
import styles from "../../../styles/Roblox.module.css";

export const config = { runtime: "experimental-edge" };

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en");
const day = new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

export async function getServerSideProps({ params }) {
  const placeId = String(params?.placeId ?? "");
  if (!PLACE_ID.test(placeId)) {
    return { props: { placeId: null, game: null, error: { status: 404, message: "That is not a Roblox place ID." } } };
  }
  try {
    // A refused or missing game is remembered too, so it isn't asked again
    // on every visit. Anything else is retried after a few minutes.
    const result = await cachedJson(`roblox-game-v1-${placeId}`, 5 * 60 * 1000, async () => {
      try {
        return { game: await loadGame(placeId) };
      } catch (error) {
        if (error instanceof RobloxError && (error.status === 403 || error.status === 404)) {
          return { error: { status: error.status, message: error.message } };
        }
        throw error;
      }
    });
    if (result.game && result.game.placeId !== placeId) {
      return { redirect: { destination: gamePageUrl(result.game.placeId), permanent: false } };
    }
    return { props: { placeId, game: result.game ?? null, error: result.error ?? null } };
  } catch (error) {
    const message = error instanceof RobloxError ? error.message : "Roblox isn't answering right now. Try again in a moment.";
    return { props: { placeId, game: null, error: { status: 503, message } } };
  }
}

function Stat({ label, value, title, children }) {
  return (
    <div className={styles.stat}>
      <dt>{label}</dt>
      <dd title={title}>{value}{children}</dd>
    </div>
  );
}

const big = (value) => (Number.isSafeInteger(value) ? compact.format(value) : "—");
const exact = (value) => (Number.isSafeInteger(value) ? whole.format(value) : undefined);

export default function RobloxGamePage({ placeId, game, error }) {
  const [likes, toggleLike] = useLikes();

  if (!game) {
    return (
      <>
        <Head>
          <title>Roblox - DigitBox</title>
          <meta name="robots" content="noindex" />
        </Head>
        <div className={`hub-page ${styles.page}`}>
          <Link href="/roblox" className={styles.backLink}><Icon name="back" size={16} /> Roblox</Link>
          <div className="hub-empty">
            <Icon name="games" />
            <h3>{error?.status === 404 ? "Experience not found" : "Can't show this experience"}</h3>
            <p>{error?.message}</p>
            <Link href="/roblox" className="hub-pill-btn">Find other games</Link>
          </div>
        </div>
      </>
    );
  }

  const card = { ...game, key: robloxKey(game.placeId), hue: Number(game.universeId.slice(-6)) % 360, thumbnail: game.images[0] ?? null };
  const saved = likes.includes(card.key);
  function save() {
    if (!saved) rememberSavedGame(card);
    toggleLike(card);
  }

  return (
    <>
      <Head>
        <title>{`${game.title} - Roblox - DigitBox`}</title>
        <meta name="description" content={`${game.title} on Roblox: live stats, pictures, and Play on Roblox or locally in DigitBox.`} />
      </Head>
      <div className={`hub-page ${styles.page}`}>
        <Link href="/roblox" className={styles.backLink}><Icon name="back" size={16} /> Roblox</Link>

        <section className={styles.gameHero} aria-labelledby="roblox-game-title">
          <div className={styles.gameArt}>
            <Artwork game={card} src={card.thumbnail} featured />
          </div>
          <div className={styles.gameHead}>
            <div className={styles.titleRow}>
              {game.icon && <img src={game.icon} alt="" width={72} height={72} referrerPolicy="no-referrer" />}
              <div>
                <h1 id="roblox-game-title">{game.title}</h1>
                {game.creator.name && (
                  <p>
                    by {game.creator.name}
                    {game.creator.verified && <span className={styles.verified} title="Verified creator"> <Icon name="check" size={14} /></span>}
                  </p>
                )}
              </div>
            </div>
            <div className={styles.gameActions}>
              <PlayButtons game={game} large />
              <button type="button" className={`hub-pill-btn ${styles.gameSave}`} aria-pressed={saved} onClick={save}>
                <Icon name={saved ? "heartFill" : "heart"} size={16} /> {saved ? "Saved" : "Save"}
              </button>
            </div>
            <p className={styles.note}>
              <strong>▶ Play</strong> opens Roblox’s web player in a new tab. <strong>Play in DigitBox (Local)</strong> runs the game here on DigitBox; you sign in with your own Roblox account.
            </p>
          </div>
        </section>

        <section className={styles.catalog} aria-labelledby="roblox-stats-title">
          <div className={styles.catalogHeader}>
            <div>
              <h2 id="roblox-stats-title">Stats</h2>
              <p>Live from Roblox, refreshed every few minutes</p>
            </div>
          </div>
          <dl className={styles.stats}>
            <Stat label="Playing now" value={big(game.playing)} title={exact(game.playing)} />
            <Stat label="Visits" value={big(game.visits)} title={exact(game.visits)} />
            <Stat label="Favorites" value={big(game.favorites)} title={exact(game.favorites)} />
            <Stat label="Rating" value={Number.isSafeInteger(game.rating) ? `${game.rating}% liked` : "—"}>
              {Number.isSafeInteger(game.rating) && (
                <>
                  <small>👍 {big(game.upVotes)} · 👎 {big(game.downVotes)}</small>
                  <span className={styles.ratingBar} aria-hidden="true"><span style={{ width: `${game.rating}%` }} /></span>
                </>
              )}
            </Stat>
            <Stat label="Server size" value={Number.isSafeInteger(game.maxPlayers) ? `${game.maxPlayers} players` : "—"} />
            <Stat label="Genre" value={game.genre || "—"}>{game.subgenre && <small>{game.subgenre}</small>}</Stat>
            <Stat label="Maturity" value={game.maturity} />
            <Stat label="Created" value={game.created ? day.format(new Date(game.created)) : "—"} />
            <Stat label="Updated" value={game.updated ? day.format(new Date(game.updated)) : "—"} />
            {game.price > 0 && <Stat label="Paid access" value={`R$ ${whole.format(game.price)}`} />}
          </dl>
        </section>

        {game.images.length > 1 && (
          <section className={styles.catalog} aria-labelledby="roblox-pictures-title">
            <div className={styles.catalogHeader}><div><h2 id="roblox-pictures-title">Pictures</h2></div></div>
            <ul className={styles.gallery}>
              {game.images.slice(1).map((src) => (
                <li key={src}><Artwork game={card} src={src} /></li>
              ))}
            </ul>
          </section>
        )}

        {game.description && (
          <section className={styles.catalog} aria-labelledby="roblox-about-title">
            <div className={styles.catalogHeader}><div><h2 id="roblox-about-title">About</h2></div></div>
            <div className={styles.about}>{game.description}</div>
          </section>
        )}
      </div>
    </>
  );
}
