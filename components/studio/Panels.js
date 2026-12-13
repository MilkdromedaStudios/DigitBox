import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../Icon";
import { ErrorNote, Loading, VipBadge } from "../platform/UI";
import { api, formatBytes, timeAgo, useApi } from "../../lib/platformClient";

// ---------------------------------------------------------------- versions

export function VersionsPanel({ project, canEdit, viewerVip, onRestored, quotas }) {
  const base = `/api/studio/projects/${project.id}`;
  const { data, loading, error, reload } = useApi(base + "/versions");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const run = async (fn) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setNote(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="st-panel">
      {canEdit && (
        <form className="pf-row-wrap" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(base + "/versions", { method: "POST", body: { label: label || "Saved version" } }); setLabel(""); }); }}>
          <input className="pf-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name this version (optional)" maxLength={80} aria-label="Version name" />
          <button type="submit" className="pf-btn pf-btn-primary pf-btn-small" disabled={busy}>Save version</button>
        </form>
      )}
      <p className="pf-hint">Your plan keeps the newest {quotas.versionsRetained} versions (published ones are always kept).</p>
      <ErrorNote error={note || error} />
      {loading && <Loading />}
      <ul className="st-list">
        {data?.versions.map((v) => (
          <li key={v.id}>
            <div>
              <strong>{v.label}</strong>
              <span className="pf-muted">{timeAgo(v.createdAt)} · {v.by} · {formatBytes(v.size)} {v.published && "· published"} {v.kind !== "snapshot" && "· " + v.kind}</span>
            </div>
            {canEdit && (
              <div className="pf-row-wrap">
                <button type="button" className="pf-btn pf-btn-small" disabled={busy} onClick={() => window.confirm("Replace your draft with this version? Your current draft is saved as a restore point first.") && run(async () => { await api(`${base}/versions/${v.id}/restore`, { method: "POST", body: {} }); onRestored(); })}>Restore</button>
                <button type="button" className="pf-btn pf-btn-small" disabled={busy || !viewerVip} title={viewerVip ? "Start a new project from this version" : "Branching is a VIP feature"} onClick={() => run(async () => { const r = await api(`${base}/versions/${v.id}/branch`, { method: "POST", body: {} }); setNote({ message: "Branch created.", link: "/studio/" + r.project.id }); })}>
                  Branch {!viewerVip && <VipBadge small />}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {note?.link && <div className="pf-note"><span>{note.message} <Link href={note.link}>Open the branch</Link></span></div>}
    </div>
  );
}

// ---------------------------------------------------------------- publish

export function PublishPanel({ project, game, isOwner, viewerVip, onChanged, beforePublish }) {
  const base = `/api/studio/projects/${project.id}`;
  const [form, setForm] = useState({
    title: game?.title || project.name,
    slug: game?.slug || project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    description: game?.description ?? project.description ?? "",
    visibility: game?.status === "unlisted" ? "unlisted" : "published",
    notes: "",
    announce: game ? game.announce : true,
    schedule: "",
    accent: game?.theme?.accent || "#8b5cf6",
    background: game?.theme?.background || "",
    banner: game?.theme?.banner || "",
    coverMediaId: game?.theme?.coverMediaId || "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const builds = useApi(game ? base + "/builds" : null, [game?.liveBuildId, game?.pendingBuildId]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  if (!isOwner) return <div className="st-panel"><p className="pf-muted">Only the project owner can publish.</p>{game && <Link href={game.url}>Open the live game</Link>}</div>;

  const publish = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await beforePublish();
      const body = { title: form.title, description: form.description, visibility: form.visibility, notes: form.notes, announce: form.announce };
      if (!game) body.slug = form.slug;
      if (form.schedule) body.scheduledAt = new Date(form.schedule).toISOString();
      if (viewerVip) body.theme = { accent: form.accent, background: form.background, banner: form.banner, coverMediaId: form.coverMediaId };
      const r = await api(base + "/publish", { method: "POST", body });
      setDone(r);
      setForm((f) => ({ ...f, notes: "", schedule: "" }));
      onChanged();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const act = async (path, body) => {
    setError(null);
    try {
      await api(base + path, { method: "POST", body });
      onChanged();
      builds.reload();
    } catch (e) {
      setError(e);
    }
  };
  const uploadCover = async (file) => {
    if (!file) return;
    try {
      const { fileToBase64 } = await import("../../lib/platformClient");
      const r = await api("/api/community/media", { method: "POST", body: { kind: "cover", filename: file.name, base64: await fileToBase64(file) } });
      setForm((f) => ({ ...f, coverMediaId: r.media.id }));
    } catch (e) {
      setError(e);
    }
  };

  return (
    <div className="st-panel">
      {game && (
        <div className={"pf-note " + (game.status === "published" || game.status === "unlisted" ? "" : "pf-note-error")}>
          <span>
            {game.liveBuildId && ["published", "unlisted"].includes(game.status) ? <>Live at <Link href={game.url}>{game.url}</Link> · {game.plays} plays</> : "Not live right now."}
            {game.scheduledAt && <> · Next release scheduled for {new Date(game.scheduledAt).toLocaleString()}</>}
          </span>
        </div>
      )}
      <form onSubmit={publish} className="st-form">
        <label className="pf-field"><span>Title</span><input value={form.title} onChange={set("title")} maxLength={80} required /></label>
        {!game && <label className="pf-field"><span>Address</span><div className="st-prefix"><span>digitbox.dev/play/</span><input value={form.slug} onChange={set("slug")} maxLength={48} required pattern="[a-z0-9\-]{3,48}" title="3-48 lowercase letters, numbers and dashes" /></div></label>}
        <label className="pf-field"><span>Description</span><textarea value={form.description} onChange={set("description")} maxLength={1000} rows={3} /></label>
        <label className="pf-field"><span>What's new in this release</span><input value={form.notes} onChange={set("notes")} maxLength={500} placeholder="Optional release notes" /></label>
        <div className="pf-row-wrap">
          <label className="pf-field pf-inline"><span>Visibility</span>
            <select value={form.visibility} onChange={set("visibility")}>
              <option value="published">Public (listed)</option>
              <option value="unlisted">Unlisted (link only)</option>
            </select>
          </label>
          <label className="pf-check"><input type="checkbox" checked={form.announce} onChange={set("announce")} /> Announce the first release in Community</label>
        </div>
        <fieldset className="st-vip-box" disabled={!viewerVip}>
          <legend>Release extras {!viewerVip && <VipBadge small />}</legend>
          <label className="pf-field pf-inline"><span>Schedule release</span><input type="datetime-local" value={form.schedule} onChange={set("schedule")} /></label>
          <div className="pf-row-wrap">
            <label className="pf-field pf-inline"><span>Accent</span><input type="color" value={form.accent} onChange={set("accent")} /></label>
            <label className="pf-field pf-inline"><span>Page background</span><input type="color" value={form.background || "#0b1020"} onChange={set("background")} /></label>
            <label className="pf-field pf-inline"><span>Cover image</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => uploadCover(e.target.files?.[0])} /></label>
          </div>
          <label className="pf-field"><span>Banner text</span><input value={form.banner} onChange={set("banner")} maxLength={100} placeholder="Shown above your game" /></label>
          {!viewerVip && <p className="pf-hint"><Link href="/vip">DigitBox VIP</Link> adds scheduled releases and custom game pages.</p>}
        </fieldset>
        <ErrorNote error={error} />
        {done && <div className="pf-note"><span>{done.game.scheduledAt ? "Release scheduled." : "Published!"} <Link href={done.game.url}>Open the game page</Link>{done.announcementPostId && <> · <Link href={"/community/post/" + done.announcementPostId}>See the announcement</Link></>}</span></div>}
        <div className="pf-row-end">
          {game && ["published", "unlisted"].includes(game.status) && <button type="button" className="pf-btn" onClick={() => window.confirm("Take this game offline?") && act("/unpublish", {})}>Unpublish</button>}
          <button type="submit" className="pf-btn pf-btn-primary" disabled={busy}><Icon name="upload" size={18} /> {busy ? "Publishing…" : form.schedule ? "Schedule release" : game?.liveBuildId ? "Publish update" : "Publish"}</button>
        </div>
      </form>
      {game && (
        <>
          <h3>Builds</h3>
          {builds.loading && <Loading />}
          <ul className="st-list">
            {builds.data?.builds.map((b) => (
              <li key={b.id}>
                <div>
                  <strong>{new Date(b.createdAt).toLocaleString()}</strong>
                  <span className="pf-muted">{formatBytes(b.size)}{b.notes ? " · " + b.notes : ""}</span>
                </div>
                {b.live ? <span className="pf-kind">Live</span> : b.pending ? <span className="pf-kind">Scheduled</span> : <button type="button" className="pf-btn pf-btn-small" onClick={() => window.confirm("Make this build live again?") && act("/rollback", { buildId: b.id })}>Roll back</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- sharing

export function SharePanel({ project, isOwner, canEdit, collaborators, quotas, onChanged }) {
  const base = `/api/studio/projects/${project.id}`;
  const links = useApi(base + "/test-links");
  const [created, setCreated] = useState(null);
  const [label, setLabel] = useState("");
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("editor");
  const [error, setError] = useState(null);
  const call = async (fn) => {
    setError(null);
    try { await fn(); } catch (e) { setError(e); }
  };
  return (
    <div className="st-panel">
      <h3>Private test links</h3>
      <p className="pf-hint">Anyone with a test link can play your current draft (not your live game) until it expires. Your plan allows {quotas.testLinks} active link{quotas.testLinks === 1 ? "" : "s"}.</p>
      {canEdit && (
        <form className="pf-row-wrap" onSubmit={(e) => { e.preventDefault(); call(async () => { const r = await api(base + "/test-links", { method: "POST", body: { label: label || "Test build" } }); setCreated(new URL(r.url, window.location.origin).toString()); setLabel(""); links.reload(); }); }}>
          <input className="pf-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Who is it for?" maxLength={60} aria-label="Link label" />
          <button type="submit" className="pf-btn pf-btn-small pf-btn-primary">Create link</button>
        </form>
      )}
      {created && (
        <div className="pf-note"><span>Copy this link now (it isn't shown again): <code className="st-code-inline">{created}</code></span><button type="button" className="pf-btn pf-btn-small" onClick={() => navigator.clipboard?.writeText(created)}>Copy</button></div>
      )}
      <ul className="st-list">
        {links.data?.links.map((l) => (
          <li key={l.id}>
            <div><strong>{l.label}</strong><span className="pf-muted">expires {new Date(l.expiresAt).toLocaleDateString()}</span></div>
            {canEdit && <button type="button" className="pf-btn pf-btn-small" onClick={() => call(async () => { await api(`${base}/test-links/${l.id}`, { method: "DELETE" }); links.reload(); })}>Revoke</button>}
          </li>
        ))}
      </ul>
      <h3>Collaborators</h3>
      <p className="pf-hint">Up to {quotas.collaboratorsPerProject} per project on this plan. Ask a friend for their account ID (shown on their Profile page).</p>
      <ul className="st-list">
        {collaborators.map((c) => (
          <li key={c.id}>
            <div><strong>{c.name}</strong><span className="pf-muted">{c.role}</span></div>
            {isOwner && <button type="button" className="pf-btn pf-btn-small" onClick={() => call(async () => { await api(`${base}/collaborators/${c.id}`, { method: "DELETE" }); onChanged(); })}>Remove</button>}
          </li>
        ))}
        {!collaborators.length && <li className="pf-muted">Just you so far.</li>}
      </ul>
      {isOwner && (
        <form className="pf-row-wrap" onSubmit={(e) => { e.preventDefault(); call(async () => { await api(base + "/collaborators", { method: "POST", body: { userId: userId.trim(), role } }); setUserId(""); onChanged(); }); }}>
          <input className="pf-input" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Account ID" aria-label="Collaborator account ID" required />
          <select className="pf-input" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role"><option value="editor">Can edit</option><option value="viewer">Can view</option></select>
          <button type="submit" className="pf-btn pf-btn-small">Invite</button>
        </form>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

// ---------------------------------------------------------------- analytics

export function AnalyticsPanel({ project, game, ownerVip }) {
  const [days, setDays] = useState(7);
  const { data, loading, error } = useApi(game ? `/api/studio/projects/${project.id}/analytics?days=${days}` : null, [days]);
  if (!game) return <div className="st-panel"><p className="pf-muted">Publish your game to see who's playing it.</p></div>;
  const max = Math.max(1, ...(data?.days || []).map((d) => d.plays));
  const exportCsv = async () => {
    const response = await api(`/api/studio/projects/${project.id}/analytics?days=${days}&format=csv`, { raw: true });
    const url = URL.createObjectURL(await response.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = game.slug + "-analytics.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="st-panel">
      <div className="pf-row-wrap">
        <select className="pf-input" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Range">
          {[7, 30, 90].map((d) => <option key={d} value={d} disabled={data && d > data.maxRange}>Last {d} days{data && d > data.maxRange ? " (VIP)" : ""}</option>)}
        </select>
        <button type="button" className="pf-btn pf-btn-small" onClick={exportCsv} disabled={!ownerVip}>Export CSV {!ownerVip && <VipBadge small />}</button>
      </div>
      <ErrorNote error={error} />
      {loading && <Loading />}
      {data && (
        <>
          <div className="st-stats">
            <div><strong>{data.totals.plays.toLocaleString()}</strong><span>plays</span></div>
            <div><strong>{data.totals.players.toLocaleString()}</strong><span>daily players</span></div>
            <div><strong>{data.allTimePlays.toLocaleString()}</strong><span>all-time plays</span></div>
            {data.retention && <div><strong>{data.retention.returnRate}%</strong><span>came back</span></div>}
          </div>
          <div className="st-chart" role="img" aria-label="Plays per day">
            {data.days.map((d) => (
              <div key={d.day} className="st-chart-bar" title={`${d.day}: ${d.plays} plays, ${d.players} players`}>
                <span style={{ height: (d.plays / max) * 100 + "%" }} />
                <small>{d.day.slice(5)}</small>
              </div>
            ))}
            {!data.days.length && <p className="pf-muted">No plays in this range yet.</p>}
          </div>
          {data.retention ? (
            <p className="pf-hint">{data.retention.uniquePlayers} signed-in and guest players; {data.retention.returningPlayers} played on more than one day.</p>
          ) : (
            <p className="pf-hint"><Link href="/vip">VIP</Link> adds retention, 90-day history and CSV export.</p>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- AI

const AI_MODES = [
  { id: "edit", label: "Edit this file", vip: false },
  { id: "explain", label: "Explain", vip: false },
  { id: "project", label: "Edit whole project", vip: true },
  { id: "debug", label: "Fix preview errors", vip: true },
  { id: "generate", label: "Generate a game", vip: true },
];

export function AiPanel({ project, openPath, viewerVip, canEdit, errors, onApply }) {
  const [mode, setMode] = useState("edit");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [applying, setApplying] = useState(false);
  useEffect(() => { setProposal(null); }, [project.id]);

  const ask = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setProposal(null);
    try {
      setProposal(await api(`/api/studio/projects/${project.id}/ai`, { method: "POST", body: { mode, prompt: prompt || undefined, path: openPath, errors: mode === "debug" ? errors : undefined } }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    setApplying(true);
    try {
      await onApply(proposal);
      setProposal(null);
      setPrompt("");
    } catch (e) {
      setError(e);
    } finally {
      setApplying(false);
    }
  };
  return (
    <div className="st-panel">
      <form onSubmit={ask} className="st-form">
        <div className="pf-chip-row" role="radiogroup" aria-label="What should the AI do?">
          {AI_MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={"pf-chip" + (mode === m.id ? " is-active" : "")} onClick={() => setMode(m.id)} disabled={(m.vip && !viewerVip) || (!canEdit && m.id !== "explain")}>
              {m.label} {m.vip && !viewerVip && <VipBadge small />}
            </button>
          ))}
        </div>
        <textarea className="pf-input" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={4000} required={mode !== "debug"}
          placeholder={{ edit: "e.g. Add a timer that counts down from 60", explain: "e.g. How does the jump work?", project: "e.g. Add a title screen and a pause menu", debug: "Optional: anything else to fix", generate: "e.g. A space shooter where you dodge asteroids and collect stars" }[mode]} aria-label="Request" />
        {mode === "debug" && <p className="pf-hint">{errors.length ? `${errors.length} error${errors.length === 1 ? "" : "s"} from the preview console will be sent.` : "Run the preview first so errors can be captured."}</p>}
        <div className="pf-row-end">
          <span className="pf-hint">{mode === "generate" ? "5 credits" : "1 credit + 1 per 8,000 characters read"}</span>
          <button type="submit" className="pf-btn pf-btn-primary" disabled={busy}>{busy ? "Thinking…" : "Ask AI"}</button>
        </div>
      </form>
      <ErrorNote error={error} />
      {proposal && (
        <div className="st-proposal">
          <p className="pf-post-body">{proposal.summary}</p>
          <p className="pf-hint">{proposal.model} · read {proposal.contextFiles.join(", ") || "no files"} · {proposal.credits.used}/{proposal.credits.limit} credits used this month</p>
          {proposal.files.length > 0 && (
            <>
              <h4>Proposed changes</h4>
              <ul className="st-list">
                {proposal.files.map((f) => <li key={f.path}><div><strong>{f.path}</strong><span className="pf-muted">{f.content.split("\n").length} lines</span></div><details><summary>View</summary><pre className="st-pre">{f.content}</pre></details></li>)}
                {proposal.deletes.map((p) => <li key={p}><div><strong>{p}</strong><span className="pf-muted">delete</span></div></li>)}
              </ul>
              <div className="pf-row-end">
                <button type="button" className="pf-btn" onClick={() => setProposal(null)}>Discard</button>
                <button type="button" className="pf-btn pf-btn-primary" onClick={apply} disabled={applying || !canEdit}>{applying ? "Applying…" : "Apply changes"}</button>
              </div>
              <p className="pf-hint">A restore point is saved before applying, so you can undo from Versions.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
