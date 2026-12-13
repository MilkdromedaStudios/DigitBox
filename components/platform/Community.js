import Link from "next/link";
import { useState } from "react";
import Icon from "../Icon";
import { AuthorName, ErrorNote, ReportButton } from "./UI";
import { api, timeAgo } from "../../lib/platformClient";

export function PostCard({ post, signedIn, onChange, full = false }) {
  const [liked, setLiked] = useState(post.liked);
  const [likes, setLikes] = useState(post.likeCount);
  const [error, setError] = useState(null);
  const like = async () => {
    try {
      const r = await api(`/api/community/posts/${post.id}/like`, { method: "POST", body: {} });
      setLiked(r.liked);
      setLikes(r.likeCount);
    } catch (e) {
      setError(e);
    }
  };
  const remove = async () => {
    if (!window.confirm("Delete this post?")) return;
    try {
      await api(`/api/community/posts/${post.id}`, { method: "DELETE" });
      onChange?.();
    } catch (e) {
      setError(e);
    }
  };
  return (
    <article className={"pf-card pf-post" + (post.pinned ? " is-pinned" : "") + " kind-" + post.kind}>
      <div className="pf-post-meta">
        <AuthorName author={post.author} />
        <span className="pf-dot" aria-hidden="true">·</span>
        <time dateTime={new Date(post.createdAt).toISOString()}>{timeAgo(post.createdAt)}</time>
        {post.kind !== "post" && <span className={"pf-kind pf-kind-" + post.kind}>{{ release: "New release", showcase: "Showcase", announcement: "DigitBox news" }[post.kind]}</span>}
        {post.pinned && <span className="pf-kind">Pinned</span>}
      </div>
      <h2 className="pf-post-title">{full ? post.title : <Link href={"/community/post/" + post.id}>{post.title}</Link>}</h2>
      <p className={"pf-post-body" + (full ? "" : " is-clamped")}>{post.body}</p>
      {post.mediaUrl && <img className="pf-post-media" src={post.mediaUrl} alt="" loading="lazy" />}
      {post.game && (
        <Link className="pf-game-chip" href={"/play/" + post.game.slug}>
          <Icon name="play" size={18} /> Play {post.game.title}
        </Link>
      )}
      <div className="pf-post-actions">
        <button type="button" className={"pf-btn pf-btn-ghost pf-btn-small" + (liked ? " is-on" : "")} onClick={like} disabled={!signedIn} aria-pressed={liked} title={signedIn ? "Like" : "Sign in to like"}>
          <Icon name="heart" size={16} /> {likes}
        </button>
        <Link className="pf-btn pf-btn-ghost pf-btn-small" href={"/community/post/" + post.id}>
          <Icon name="posts" size={16} /> {post.commentCount}
        </Link>
        <span className="pf-grow" />
        {post.mine ? (
          <button type="button" className="pf-btn pf-btn-ghost pf-btn-small" onClick={remove}><Icon name="trash" size={16} /> Delete</button>
        ) : (
          <ReportButton targetType="post" targetId={post.id} signedIn={signedIn} />
        )}
      </div>
      <ErrorNote error={error} />
    </article>
  );
}

export function AgeGate({ onDone }) {
  const [year, setYear] = useState("");
  const [error, setError] = useState(null);
  const submit = async (event) => {
    event.preventDefault();
    try {
      await api("/api/community/me", { method: "PUT", body: { birthYear: Number(year) } });
      onDone();
    } catch (e) {
      setError(e);
    }
  };
  return (
    <form className="pf-card pf-age" onSubmit={submit}>
      <h2>Before you post</h2>
      <p>Tell us the year you were born so we can apply the right safety settings. We only keep an age group, never the year. You can't change it later without contacting support.</p>
      <label className="pf-field pf-inline">
        <span>Birth year</span>
        <input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} required />
      </label>
      <button type="submit" className="pf-btn pf-btn-primary">Confirm</button>
      <ErrorNote error={error} />
    </form>
  );
}
