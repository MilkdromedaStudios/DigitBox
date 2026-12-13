import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import Icon from "../../components/Icon";
import GameHost from "../../components/platform/GameHost";
import { AuthorName, Empty, ErrorNote, Loading, ReportButton } from "../../components/platform/UI";
import { api, timeAgo, useAccount } from "../../lib/platformClient";

export default function PlayGame() {
  const router = useRouter();
  const slug = typeof router.query.slug === "string" ? router.query.slug : "";
  const { user } = useAccount();
  const [state, setState] = useState({ loading: true, game: null, error: null });
  const [collections, setCollections] = useState(null);
  const [note, setNote] = useState(null);
  const frameRef = useRef(null);
  const counted = useRef("");

  useEffect(() => {
    if (!slug) return;
    api("/api/play/games/" + encodeURIComponent(slug))
      .then((r) => setState({ loading: false, game: r.game, error: null }))
      .catch((error) => setState({ loading: false, game: null, error }));
  }, [slug, user]);

  // One play per page view, counted once the game page is shown.
  useEffect(() => {
    if (!state.game || counted.current === state.game.slug) return;
    counted.current = state.game.slug;
    api(`/api/play/games/${encodeURIComponent(state.game.slug)}/play`, { method: "POST", body: {} }).catch(() => {});
  }, [state.game]);

  useEffect(() => {
    if (user) api("/api/community/collections").then((r) => setCollections(r.collections)).catch(() => setCollections(null));
  }, [user]);

  if (state.loading) return <div className="pf-page"><Loading /></div>;
  if (state.error) return <div className="pf-page"><Empty icon="games" title="Game not found"><p>{state.error.message}</p><Link href="/play">Browse community games</Link></Empty></div>;
  const game = state.game;
  const theme = game.theme || {};

  const fullscreen = () => frameRef.current?.requestFullscreen?.().catch(() => {});
  const addTo = async (collectionId) => {
    try {
      await api(`/api/community/collections/${collectionId}/items`, { method: "POST", body: { gameSlug: game.slug } });
      setNote({ message: "Added to your collection." });
    } catch (error) {
      setNote(error);
    }
  };

  return (
    <div className="pf-page pf-play" style={{ ...(theme.accent ? { "--game-accent": theme.accent } : {}), ...(theme.background ? { "--game-bg": theme.background } : {}) }}>
      <Head>
        <title>{game.title} · DigitBox</title>
        <meta name="description" content={game.description.slice(0, 160)} />
      </Head>
      {theme.banner && <div className="pf-game-banner">{theme.banner}</div>}
      <div className="pf-player-wrap">
        <GameHost frameRef={frameRef} src={game.runUrl} slug={game.slug} title={game.title} />
      </div>
      <div className="pf-play-bar">
        <div>
          <h1>{game.title}</h1>
          <div className="pf-post-meta">
            <AuthorName author={game.creator} />
            <span className="pf-dot">·</span>
            <span>{game.plays.toLocaleString()} plays</span>
            <span className="pf-dot">·</span>
            <span>Updated {timeAgo(game.updatedAt)}</span>
          </div>
        </div>
        <div className="pf-header-actions">
          <button type="button" className="pf-btn" onClick={fullscreen}><Icon name="expand" size={18} /> Full screen</button>
          {collections && collections.length > 0 && (
            <select className="pf-btn" defaultValue="" onChange={(e) => e.target.value && addTo(e.target.value)} aria-label="Add to collection">
              <option value="" disabled>Add to collection…</option>
              {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          {game.isOwner && <Link className="pf-btn" href="/studio">Edit in Studio</Link>}
          {!game.isOwner && <ReportButton targetType="game" targetId={game.id} signedIn={Boolean(user)} />}
        </div>
      </div>
      {note && (note instanceof Error ? <ErrorNote error={note} /> : <div className="pf-note"><span>{note.message}</span></div>)}
      {!user && <div className="pf-note"><span><Link href="/login">Sign in</Link> to keep your progress in this game.</span></div>}
      <section className="pf-card">
        <h2>About this game</h2>
        <p className="pf-post-body">{game.description || "No description yet."}</p>
        {game.releaseNotes && (<><h3>What's new</h3><p className="pf-post-body">{game.releaseNotes}</p></>)}
        <p className="pf-hint"><Icon name="shield" size={14} /> This game was made by a DigitBox creator. It runs in a sandbox and can't see your account, password or other DigitBox data.</p>
      </section>
    </div>
  );
}
