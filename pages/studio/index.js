import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import Icon from "../../components/Icon";
import { Empty, ErrorNote, Loading, Meter, PageHeader, SignInPrompt, VipBadge } from "../../components/platform/UI";
import DeleteProjectDialog, { deletedMessage } from "../../components/studio/DeleteProjectDialog";
import { api, timeAgo, useAccount, useApi } from "../../lib/platformClient";

function NewProject({ templates, onCancel }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("platformer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api("/api/studio/projects", { method: "POST", body: { name, template } });
      router.push("/studio/" + r.project.id);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <form className="pf-card pf-new-project" onSubmit={create}>
      <h2>New project</h2>
      <label className="pf-field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus placeholder="My awesome game" />
      </label>
      <fieldset className="pf-template-grid">
        <legend>Start from</legend>
        {templates.map((t) => (
          <label key={t.id} className={"pf-template" + (template === t.id ? " is-selected" : "") + (t.locked ? " is-locked" : "")}>
            <input type="radio" name="template" value={t.id} checked={template === t.id} onChange={() => setTemplate(t.id)} disabled={t.locked} />
            <strong>{t.name} {t.vip && <VipBadge small />}</strong>
            <span>{t.description}</span>
            <span className="pf-muted">{t.engine === "visual" ? "Visual editor + code" : "Code editor"}</span>
          </label>
        ))}
      </fieldset>
      <ErrorNote error={error} />
      <div className="pf-row-end">
        <button type="button" className="pf-btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="pf-btn pf-btn-primary" disabled={busy}>{busy ? "Creating…" : "Create project"}</button>
      </div>
    </form>
  );
}

export default function StudioHome() {
  const { user, loading: accountLoading } = useAccount();
  const { data, loading, error, reload } = useApi(user ? "/api/studio/overview" : null, [user]);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState("");
  const router = useRouter();

  // The editor sends people here after deleting a project, with a message to show.
  useEffect(() => {
    if (!router.isReady || typeof router.query.deleted !== "string") return;
    setNotice(router.query.deleted.slice(0, 200));
    router.replace("/studio", undefined, { shallow: true });
  }, [router.isReady, router.query.deleted]); // eslint-disable-line react-hooks/exhaustive-deps

  if (accountLoading) return <div className="pf-page"><Loading /></div>;
  if (!user) {
    return (
      <div className="pf-page">
        <Head><title>Studio · DigitBox</title></Head>
        <PageHeader icon="studio" title="DigitBox Studio" subtitle="Make your own browser games with code or a visual level editor, then publish them to the DigitBox community." />
        <SignInPrompt what="start creating" />
      </div>
    );
  }

  const q = data?.plan?.quotas;
  return (
    <div className="pf-page">
      <Head><title>Studio · DigitBox</title></Head>
      <PageHeader
        icon="studio"
        title="DigitBox Studio"
        subtitle="Build, test and publish games. Your edits stay private until you publish."
        actions={
          <>
            <Link className="pf-btn" href="/play"><Icon name="games" size={18} /> Community games</Link>
            <button type="button" className="pf-btn pf-btn-primary" onClick={() => setCreating(true)}><Icon name="plus" size={18} /> New project</button>
          </>
        }
      />
      <ErrorNote error={error} onRetry={reload} />
      {notice && (
        <div className="pf-note" role="status">
          <span>{notice}</span>
          <button type="button" className="pf-btn pf-btn-ghost pf-btn-small" onClick={() => setNotice("")} aria-label="Dismiss">Dismiss</button>
        </div>
      )}
      {loading && !data && <Loading />}
      {data && (
        <div className="pf-layout">
          <div className="pf-col-main">
            {creating && <NewProject templates={data.templates} onCancel={() => setCreating(false)} />}
            {data.projects.length ? (
              <div className="pf-project-grid">
                {data.projects.map((p) => (
                  <div key={p.id} className="pf-project-tile">
                    <Link href={"/studio/" + p.id} className="pf-card pf-project-card">
                      <div className="pf-project-icon" aria-hidden="true"><Icon name={p.engine === "visual" ? "games" : "code"} size={28} /></div>
                      <h3>{p.name}</h3>
                      <p className="pf-muted">Edited {timeAgo(p.updatedAt)}{p.role !== "owner" ? " · " + p.role : ""}</p>
                      {p.game && <span className={"pf-kind pf-status-" + p.game.status}>{p.game.status === "published" ? "Live" : p.game.status}</span>}
                    </Link>
                    {p.role === "owner" && (
                      <button type="button" className="pf-project-delete" onClick={() => setDeleting(p)} aria-label={"Delete " + p.name} title="Delete game">
                        <Icon name="trash" size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              !creating && (
                <Empty icon="studio" title="Make your first game">
                  <p>Pick a template to start. The visual platformer is a great first project.</p>
                  <button type="button" className="pf-btn pf-btn-primary" onClick={() => setCreating(true)}>New project</button>
                </Empty>
              )
            )}
            {deleting && (
              <DeleteProjectDialog
                project={deleting}
                onClose={() => setDeleting(null)}
                onDeleted={(result) => { setNotice(deletedMessage(deleting.name, result)); setDeleting(null); reload(); }}
              />
            )}
          </div>
          <aside className="pf-col-side">
            <section className="pf-card">
              <h2>Your plan {data.plan.vip ? <VipBadge /> : <span className="pf-kind">Free</span>}</h2>
              <Meter label="Storage" used={data.usage.storageUsed} limit={q.storageBytes} bytes />
              <Meter label="Projects" used={data.usage.ownedProjects} limit={q.maxProjects} />
              <Meter label="Published games" used={data.usage.publishedGames} limit={q.maxPublishedGames} />
              <p className="pf-hint">Uploads up to {Math.round(q.maxUploadBytes / 1048576)} MB per file · {q.versionsRetained} saved versions per project.</p>
              {!data.plan.vip && <Link className="pf-btn pf-btn-vip" href="/vip">Get more with VIP</Link>}
            </section>
            <section className="pf-card">
              <h2>How publishing works</h2>
              <ol className="pf-list">
                <li>Edit your draft and press Preview to test it.</li>
                <li>Publish to create a build. Players only ever get published builds.</li>
                <li>Keep editing safely; publish again when it's ready, or roll back.</li>
              </ol>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
