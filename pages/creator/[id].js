import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import Icon from "../../components/Icon";
import { Empty, ErrorNote, Loading, ReportButton, VipBadge } from "../../components/platform/UI";
import { PostCard } from "../../components/platform/Community";
import { api, useAccount, useApi } from "../../lib/platformClient";

// A creator's portfolio: published games, posts, follow button. The bio and
// custom theme appear only when the creator chose a public profile.
export default function CreatorPage() {
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : "";
  const { user } = useAccount();
  const { data, loading, error, reload } = useApi(id ? "/api/community/creators/" + encodeURIComponent(id) : null, [user]);
  const [followError, setFollowError] = useState(null);

  if (loading) return <div className="pf-page"><Loading /></div>;
  if (error) return <div className="pf-page"><Empty icon="user" title="Creator not found"><p>{error.message}</p></Empty></div>;
  if (!data) return null;
  const { creator, games, posts } = data;

  const follow = async () => {
    try {
      await api("/api/community/follow/" + creator.id, { method: "POST", body: {} });
      reload();
    } catch (e) {
      setFollowError(e);
    }
  };

  return (
    <div className="pf-page">
      <Head><title>{creator.name} · DigitBox creator</title></Head>
      <header className="pf-creator-hero" style={creator.accent ? { "--creator-accent": creator.accent } : undefined}>
        <span className="pf-avatar pf-avatar-lg" aria-hidden="true">{creator.name.slice(0, 1).toUpperCase()}</span>
        <div>
          <h1>{creator.name} {creator.vip && <VipBadge />}</h1>
          {creator.banner && <p className="pf-creator-banner">{creator.banner}</p>}
          {creator.bio && <p className="pf-post-body">{creator.bio}</p>}
          <p className="pf-muted">{creator.followers} follower{creator.followers === 1 ? "" : "s"} · {games.length} game{games.length === 1 ? "" : "s"}</p>
        </div>
        <div className="pf-header-actions">
          {creator.isSelf ? (
            <Link className="pf-btn" href="/vip#profile">Edit profile</Link>
          ) : user ? (
            <button type="button" className={"pf-btn " + (creator.following ? "" : "pf-btn-primary")} onClick={follow}>
              {creator.following ? "Following" : "Follow"}
            </button>
          ) : (
            <Link className="pf-btn pf-btn-primary" href="/login">Sign in to follow</Link>
          )}
          {!creator.isSelf && <ReportButton targetType="user" targetId={creator.id} signedIn={Boolean(user)} />}
        </div>
      </header>
      <ErrorNote error={followError} />
      <h2 className="pf-section-title"><Icon name="games" size={22} /> Games</h2>
      {games.length ? (
        <div className="pf-game-grid">
          {games.map((g) => (
            <Link key={g.slug} href={"/play/" + g.slug} className="pf-card pf-game-card" style={g.theme?.accent ? { "--game-accent": g.theme.accent } : undefined}>
              <div className="pf-game-cover" aria-hidden="true">{g.title.slice(0, 1)}</div>
              <h3>{g.title}</h3>
              <p className="pf-muted">{g.plays.toLocaleString()} plays</p>
            </Link>
          ))}
        </div>
      ) : (
        <p className="pf-muted">No published games yet.</p>
      )}
      <h2 className="pf-section-title"><Icon name="posts" size={22} /> Posts</h2>
      {posts.length ? posts.map((p) => <PostCard key={p.id} post={p} signedIn={Boolean(user)} />) : <p className="pf-muted">No posts yet.</p>}
    </div>
  );
}
