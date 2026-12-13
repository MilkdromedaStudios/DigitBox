import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useCallback, useEffect, useState } from "react";
import Icon from "../../../components/Icon";
import { AuthorName, Empty, ErrorNote, Loading, ReportButton } from "../../../components/platform/UI";
import { AgeGate, PostCard } from "../../../components/platform/Community";
import { api, timeAgo, useAccount } from "../../../lib/platformClient";

export default function PostPage() {
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : "";
  const { user } = useAccount();
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [me, setMe] = useState(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setState({ loading: false, data: await api("/api/community/posts/" + encodeURIComponent(id)), error: null });
    } catch (e) {
      setState({ loading: false, data: null, error: e });
    }
  }, [id]);

  useEffect(() => { load(); }, [load, user]);
  useEffect(() => {
    if (user) api("/api/community/me").then(setMe).catch(() => setMe(null));
  }, [user]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/community/posts/${id}/comments`, { method: "POST", body: { body: comment } });
      setComment("");
      load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const removeComment = async (commentId) => {
    if (!window.confirm("Delete this comment?")) return;
    await api("/api/community/comments/" + commentId, { method: "DELETE" }).catch(setError);
    load();
  };

  if (state.loading) return <div className="pf-page"><Loading /></div>;
  if (state.error) return <div className="pf-page"><Empty icon="posts" title="Post not found"><p>{state.error.message}</p><Link href="/community">Back to Community</Link></Empty></div>;
  const { post, comments } = state.data;
  const age = me?.profile?.ageGroup;

  return (
    <div className="pf-page pf-narrow">
      <Head><title>{post.title} · DigitBox Community</title></Head>
      <Link href="/community" className="pf-back"><Icon name="back" size={18} /> Community</Link>
      <PostCard post={post} signedIn={Boolean(user)} full onChange={() => router.push("/community")} />
      <section className="pf-card" aria-label="Comments">
        <h2>{post.commentCount} comment{post.commentCount === 1 ? "" : "s"}</h2>
        {user && age === "unknown" && <AgeGate onDone={() => api("/api/community/me").then(setMe)} />}
        {user && (age === "teen" || age === "adult") && (
          <form className="pf-comment-form" onSubmit={submit}>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3} placeholder="Add a kind comment…" required aria-label="Comment" />
            <button type="submit" className="pf-btn pf-btn-primary" disabled={busy}>{busy ? "Posting…" : "Comment"}</button>
          </form>
        )}
        {!user && <p className="pf-muted"><Link href="/login">Sign in</Link> to comment.</p>}
        <ErrorNote error={error} />
        <ul className="pf-comments">
          {comments.map((c) => (
            <li key={c.id}>
              <div className="pf-post-meta">
                <AuthorName author={c.author} />
                <span className="pf-dot">·</span>
                <span>{timeAgo(c.createdAt)}</span>
                <span className="pf-grow" />
                {c.mine ? (
                  <button type="button" className="pf-btn pf-btn-ghost pf-btn-small" onClick={() => removeComment(c.id)}>Delete</button>
                ) : (
                  <ReportButton targetType="comment" targetId={c.id} signedIn={Boolean(user)} />
                )}
              </div>
              <p className="pf-post-body">{c.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
