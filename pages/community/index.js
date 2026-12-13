import Head from "next/head";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon";
import { LaunchBanner } from "../../components/platform/Launch";
import { Empty, ErrorNote, Loading, PageHeader, Tabs } from "../../components/platform/UI";
import { AgeGate, PostCard } from "../../components/platform/Community";
import { api, fileToBase64, useAccount } from "../../lib/platformClient";

const FILTERS = [
  { id: "all", label: "Latest", icon: "home" },
  { id: "following", label: "Following", icon: "heart" },
  { id: "release", label: "Releases", icon: "games" },
  { id: "showcase", label: "Showcase", icon: "studio" },
  { id: "announcement", label: "News", icon: "info" },
];

function Composer({ viewer, onPosted }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [kind, setKind] = useState("post");
  const [gameSlug, setGameSlug] = useState("");
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!open) {
    return (
      <button type="button" className="pf-card pf-composer-open" onClick={() => setOpen(true)}>
        <Icon name="plus" /> Share something with the community…
      </button>
    );
  }
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let mediaId;
      if (image) {
        const media = await api("/api/community/media", { method: "POST", body: { kind: "attachment", filename: image.name, base64: await fileToBase64(image) } });
        mediaId = media.media.id;
      }
      await api("/api/community/posts", { method: "POST", body: { title, body, kind, gameSlug: gameSlug || undefined, mediaId } });
      setTitle("");
      setBody("");
      setGameSlug("");
      setImage(null);
      setOpen(false);
      onPosted();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="pf-card pf-composer" onSubmit={submit}>
      <label className="pf-field">
        <span>Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required minLength={3} />
      </label>
      <label className="pf-field">
        <span>Post</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={5} required />
      </label>
      <div className="pf-row-wrap">
        <label className="pf-field pf-inline">
          <span>Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="post">Post</option>
            <option value="showcase">Showcase</option>
            {viewer?.admin && <option value="announcement">Announcement</option>}
          </select>
        </label>
        <label className="pf-field pf-inline">
          <span>Link a game (address)</span>
          <input value={gameSlug} onChange={(e) => setGameSlug(e.target.value.toLowerCase())} placeholder="my-game" maxLength={48} />
        </label>
        <label className="pf-field pf-inline">
          <span>Image</span>
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => setImage(e.target.files?.[0] || null)} />
        </label>
      </div>
      <p className="pf-hint">Be kind. Don't share personal information like your address, phone number, school or passwords.</p>
      <ErrorNote error={error} />
      <div className="pf-row-end">
        <button type="button" className="pf-btn" onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className="pf-btn pf-btn-primary" disabled={busy}>{busy ? "Posting…" : "Post"}</button>
      </div>
    </form>
  );
}

function Events() {
  const [events, setEvents] = useState(null);
  useEffect(() => {
    api("/api/community/events").then((r) => setEvents(r.events)).catch(() => setEvents([]));
  }, []);
  if (!events?.length) return null;
  return (
    <section className="pf-card pf-events" aria-label="Community events">
      <h2><Icon name="flag" size={20} /> Events</h2>
      <ul>
        {events.map((e) => (
          <li key={e.id} className={e.locked ? "is-locked" : ""}>
            <strong>{e.title}</strong> {e.vipOnly && <span className="pf-vip-badge is-small">VIP</span>} {e.live && <span className="pf-kind">Live now</span>}
            <span className="pf-muted">{new Date(e.startsAt).toLocaleString()} – {new Date(e.endsAt).toLocaleString()}</span>
            <p>{e.description}</p>
            {e.locked && <Link href="/vip">Join DigitBox VIP to take part</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function CommunityPage() {
  const { user, loading: accountLoading } = useAccount();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState({ loading: true, posts: [], next: null, viewer: null, error: null });

  const load = useCallback(async (before = null) => {
    const params = new URLSearchParams();
    if (filter === "following") params.set("following", "1");
    else if (filter !== "all") params.set("kind", filter);
    if (search) params.set("q", search);
    if (before) params.set("before", String(before));
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const r = await api("/api/community/feed?" + params);
      setState((s) => ({ loading: false, posts: before ? [...s.posts, ...r.posts] : r.posts, next: r.nextBefore, viewer: r.viewer, error: null }));
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, [filter, search]);

  useEffect(() => {
    if (!accountLoading) load();
  }, [load, accountLoading, user]);

  const viewer = state.viewer;
  const needsAge = viewer && viewer.ageGroup === "unknown";
  const readOnly = viewer && viewer.ageGroup === "under13";

  return (
    <div className="pf-page">
      <Head><title>Community · DigitBox</title></Head>
      <PageHeader
        icon="community"
        title="Community"
        subtitle="Share what you're making, find new games and cheer on other creators."
        actions={<Link className="pf-btn" href="/play"><Icon name="games" size={18} /> Community games</Link>}
      />
      <div className="pf-layout">
        <div className="pf-col-main">
          {!user && !accountLoading && (
            <div className="pf-note"><span>Reading is open to everyone. <Link href="/login">Sign in</Link> to post, comment and follow creators.</span></div>
          )}
          {needsAge && <AgeGate onDone={() => load()} />}
          {readOnly && <div className="pf-note"><span>Accounts under 13 can read the community, play games and build in Studio, but can't post publicly.</span></div>}
          {viewer?.suspended && <div className="pf-note pf-note-error"><span>Your account is suspended from posting right now.</span></div>}
          {viewer && !needsAge && !readOnly && !viewer.suspended && <Composer viewer={viewer} onPosted={() => load()} />}

          {filter === "all" && !search && <LaunchBanner />}

          <div className="pf-toolbar">
            <Tabs tabs={FILTERS.filter((f) => f.id !== "following" || user)} value={filter} onChange={setFilter} label="Filter posts" />
            <form className="pf-search" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); }}>
              <input className="pf-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search posts" aria-label="Search posts" maxLength={80} />
              <button type="submit" className="pf-btn pf-btn-small" aria-label="Search"><Icon name="search" size={16} /></button>
            </form>
          </div>

          <ErrorNote error={state.error} onRetry={() => load()} />
          {state.posts.map((post) => (
            <PostCard key={post.id} post={post} signedIn={Boolean(user)} onChange={() => load()} />
          ))}
          {state.loading && <Loading />}
          {!state.loading && !state.posts.length && !state.error && (
            <Empty icon="community" title={search ? "No posts match your search" : filter === "following" ? "No posts from people you follow yet" : "Be the first to post"}>
              <p>{filter === "following" ? "Follow creators from their pages to see their posts here." : search ? "Try different words." : filter === "release" ? "Publish a game from Studio and it's announced here as a release." : "Share what you're working on, or publish a game from Studio to post its release."}</p>
              {!search && filter !== "following" && <div className="pf-row-wrap" style={{ justifyContent: "center" }}><Link className="pf-btn pf-btn-primary" href="/studio">Open Studio</Link>{!user && <Link className="pf-btn" href="/login">Sign in to post</Link>}</div>}
            </Empty>
          )}
          {state.next && !state.loading && (
            <button type="button" className="pf-btn pf-load-more" onClick={() => load(state.next)}>Load more</button>
          )}
        </div>
        <aside className="pf-col-side">
          <Events />
          <section className="pf-card">
            <h2><Icon name="shield" size={20} /> Community rules</h2>
            <ul className="pf-list">
              <li>Be kind. No bullying, hate or threats.</li>
              <li>Keep it suitable for all ages.</li>
              <li>Never share personal information: yours or anyone else's.</li>
              <li>No spam, scams or cheats.</li>
              <li>See something wrong? Use Report.</li>
            </ul>
            <p className="pf-hint">There are no private messages on DigitBox; everything is public and moderated.</p>
          </section>
          <section className="pf-card">
            <h2><Icon name="studio" size={20} /> Make a game</h2>
            <p>Build your own game in DigitBox Studio and share it here when it's ready.</p>
            <Link className="pf-btn pf-btn-primary" href="/studio">Open Studio</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
