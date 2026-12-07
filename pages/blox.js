import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import Icon from "../components/Icon";
import { playOnRobloxUrl } from "../lib/robloxLinks";

const PLACE_ID = /^[1-9]\d{0,19}$/;

// Normally digitbox.dev/blox/ is served by DigitBox's Roblox player Worker
// (routes digitbox.dev/blox* and digitbox.dev/wisp*). This page only shows up
// when those routes are not set up yet.
export default function BloxFallback() {
  const { query } = useRouter();
  const placeId = PLACE_ID.test(String(query.placeId ?? "")) ? String(query.placeId) : null;
  return (
    <>
      <Head>
        <title>Local play - DigitBox</title>
        <meta name="robots" content="noindex" />
      </Head>
      <div className="hub-page">
        <div className="hub-empty">
          <Icon name="games" />
          <h3>Local play isn’t switched on yet</h3>
          <p>DigitBox’s own Roblox player isn’t connected right now. You can still play this game in Roblox’s web player.</p>
          <p style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            {placeId && (
              <a className="hub-pill-btn is-primary" href={playOnRobloxUrl(placeId)} target="_blank" rel="noopener noreferrer">
                <Icon name="play" size={14} /> Play on Roblox
              </a>
            )}
            <Link className="hub-pill-btn" href={placeId ? `/roblox/game/${placeId}` : "/roblox"}>Back to Roblox</Link>
          </p>
        </div>
      </div>
    </>
  );
}
