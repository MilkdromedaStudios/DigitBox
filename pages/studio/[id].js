import Head from "next/head";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../../components/Icon";
import GameHost from "../../components/platform/GameHost";
import { ErrorNote, Loading, SignInPrompt, VipBadge } from "../../components/platform/UI";
import { AiPanel, AnalyticsPanel, PublishPanel, SharePanel, VersionsPanel } from "../../components/studio/Panels";
import DeleteProjectDialog, { deletedMessage } from "../../components/studio/DeleteProjectDialog";
import { api, fileToBase64, formatBytes, useAccount } from "../../lib/platformClient";

// The editors are heavy (CodeMirror, canvas tooling), so they load only on
// the Studio page and only in the browser.
const CodeEditor = dynamic(() => import("../../components/studio/CodeEditor"), { ssr: false, loading: () => <Loading label="Loading editor…" /> });
const SceneEditor = dynamic(() => import("../../components/studio/SceneEditor"), { ssr: false, loading: () => <Loading label="Loading visual editor…" /> });

const SIDE_TABS = [
  { id: "preview", label: "Preview", icon: "play" },
  { id: "ai", label: "AI", icon: "ai" },
  { id: "publish", label: "Publish", icon: "upload" },
  { id: "versions", label: "Versions", icon: "history" },
  { id: "share", label: "Share", icon: "community" },
  { id: "analytics", label: "Analytics", icon: "chart" },
  { id: "settings", label: "Settings", icon: "settings" },
];

function useDarkTheme() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    const read = () => setDark(document.body.dataset.theme !== "light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

function FileTree({ files, openPath, dirty, onOpen, canEdit, onNew, onUpload, onRename, onDelete, entry }) {
  const groups = useMemo(() => {
    const map = new Map();
    for (const f of files) {
      const slash = f.path.lastIndexOf("/");
      const dir = slash === -1 ? "" : f.path.slice(0, slash);
      if (!map.has(dir)) map.set(dir, []);
      map.get(dir).push(f);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [files]);
  const uploadRef = useRef(null);
  return (
    <nav className="st-tree" aria-label="Project files">
      <div className="st-tree-head">
        <strong>Files</strong>
        {canEdit && (
          <span>
            <button type="button" className="st-icon-btn" onClick={onNew} title="New file" aria-label="New file"><Icon name="plus" size={16} /></button>
            <button type="button" className="st-icon-btn" onClick={() => uploadRef.current?.click()} title="Upload files" aria-label="Upload files"><Icon name="upload" size={16} /></button>
            <input ref={uploadRef} type="file" multiple hidden onChange={(e) => { onUpload([...e.target.files]); e.target.value = ""; }} />
          </span>
        )}
      </div>
      {groups.map(([dir, list]) => (
        <div key={dir || "/"} className="st-tree-group">
          {dir && <div className="st-tree-dir">{dir}/</div>}
          <ul>
            {list.map((f) => (
              <li key={f.path} className={f.path === openPath ? "is-open" : ""}>
                <button type="button" onClick={() => onOpen(f)} title={`${f.path} · ${formatBytes(f.size)}`}>
                  <Icon name={f.text ? "code" : "file"} size={14} />
                  <span>{f.path.slice(dir ? dir.length + 1 : 0)}</span>
                  {dirty.has(f.path) && <span className="st-dot" aria-label="unsaved">●</span>}
                  {f.path === entry && <span className="pf-kind">start</span>}
                </button>
                {canEdit && (
                  <span className="st-tree-actions">
                    <button type="button" onClick={() => onRename(f.path)} aria-label={"Rename " + f.path} title="Rename"><Icon name="file" size={13} /></button>
                    <button type="button" onClick={() => onDelete(f.path)} aria-label={"Delete " + f.path} title="Delete"><Icon name="trash" size={13} /></button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function PreviewPanel({ projectId, viewerVip, consoleLines, setConsoleLines, onFlush, refreshKey }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState(null);
  const [perf, setPerf] = useState(null);
  const [profile, setProfile] = useState(false);
  const [busy, setBusy] = useState(false);
  const frameRef = useRef(null);
  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await onFlush();
      const r = await api(`/api/studio/projects/${projectId}/preview`, { method: "POST", body: {} });
      setConsoleLines([]);
      setPerf(null);
      setUrl(r.url + (r.url.includes("?") ? "&" : "?") + "t=" + Date.now());
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }, [projectId, onFlush, setConsoleLines]);
  useEffect(() => { if (refreshKey) run(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const onConsole = useCallback((line) => setConsoleLines((lines) => [...lines.slice(-199), line]), [setConsoleLines]);
  const onPerf = useCallback((p) => setPerf(p), []);
  return (
    <div className="st-preview">
      <div className="pf-row-wrap">
        <button type="button" className="pf-btn pf-btn-primary pf-btn-small" onClick={run} disabled={busy}><Icon name="play" size={16} /> {url ? "Restart" : "Run"}</button>
        <label className="pf-check" title={viewerVip ? "Measure frame rate and long tasks" : "Performance profiling is a VIP feature"}>
          <input type="checkbox" checked={profile} disabled={!viewerVip} onChange={(e) => { setProfile(e.target.checked); if (url) run(); }} /> Profiler {!viewerVip && <VipBadge small />}
        </label>
        {url && <button type="button" className="pf-btn pf-btn-small" onClick={() => frameRef.current?.requestFullscreen?.()}>Fullscreen</button>}
      </div>
      <ErrorNote error={error} />
      <div className="st-preview-frame">
        {url ? <GameHost key={url + profile} src={url} title="Preview" onConsole={onConsole} onPerf={onPerf} profile={profile} frameRef={frameRef} /> : <div className="st-preview-empty"><p>Press Run to play your current draft. Unsaved changes are saved first.</p><p className="pf-hint">Previews run in a locked-down sandbox and never touch your published game.</p></div>}
      </div>
      {profile && perf && (
        <div className="st-stats st-perf">
          <div><strong>{Math.round(perf.fps)}</strong><span>FPS</span></div>
          <div><strong>{perf.avgMs.toFixed(1)}</strong><span>avg ms</span></div>
          <div><strong>{perf.p95Ms.toFixed(1)}</strong><span>p95 ms</span></div>
          <div><strong>{perf.longTasks}</strong><span>long tasks</span></div>
          {perf.memoryMb != null && <div><strong>{perf.memoryMb.toFixed(0)}</strong><span>MB heap</span></div>}
          <div><strong>{perf.nodes}</strong><span>DOM nodes</span></div>
        </div>
      )}
      <div className="st-console" role="log" aria-label="Console">
        <div className="st-console-head"><strong>Console</strong><button type="button" className="pf-link-btn" onClick={() => setConsoleLines([])}>Clear</button></div>
        {consoleLines.length ? consoleLines.map((l, i) => <div key={i} className={"st-console-line is-" + l.level}>{l.text}</div>) : <div className="pf-muted">No output yet.</div>}
      </div>
    </div>
  );
}

function SettingsPanel({ data, canEdit, isOwner, onChanged }) {
  const router = useRouter();
  const { project } = data;
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description || "");
  const [entry, setEntry] = useState(project.entry);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await api(`/api/studio/projects/${project.id}`, { method: "PATCH", body: { name, description, entry } });
      setSaved(true);
      onChanged();
    } catch (e) {
      setError(e);
    }
  };
  const [deleting, setDeleting] = useState(false);
  return (
    <div className="st-panel">
      <form className="st-form" onSubmit={save}>
        <label className="pf-field"><span>Project name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required disabled={!canEdit} /></label>
        <label className="pf-field"><span>Description</span><textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} disabled={!canEdit} /></label>
        <label className="pf-field"><span>Start file</span>
          <select value={entry} onChange={(e) => setEntry(e.target.value)} disabled={!canEdit}>
            {data.files.filter((f) => /\.html?$/.test(f.path)).map((f) => <option key={f.path} value={f.path}>{f.path}</option>)}
          </select>
        </label>
        <ErrorNote error={error} />
        {saved && <div className="pf-note"><span>Saved.</span></div>}
        {canEdit && <div className="pf-row-end"><button type="submit" className="pf-btn pf-btn-primary">Save settings</button></div>}
      </form>
      <h3>Storage</h3>
      <p className="pf-muted">This project's owner is using {formatBytes(data.storageUsed)} of {formatBytes(data.quotas.storageBytes)}. Uploads can be up to {formatBytes(data.quotas.maxUploadBytes)} each.</p>
      {data.project.parentProjectId && <p className="pf-muted">Branched from <Link href={"/studio/" + data.project.parentProjectId}>another project</Link>.</p>}
      {isOwner && (
        <>
          <h3>Danger zone</h3>
          <p className="pf-muted">Deleting removes this project, its versions and its published game for good.</p>
          <button type="button" className="pf-btn pf-btn-danger" onClick={() => setDeleting(true)}><Icon name="trash" size={16} /> Delete project</button>
          {deleting && (
            <DeleteProjectDialog
              project={{ id: project.id, name: project.name, game: data.game }}
              onClose={() => setDeleting(false)}
              onDeleted={(result) => router.push({ pathname: "/studio", query: { deleted: deletedMessage(project.name, result) } })}
            />
          )}
        </>
      )}
    </div>
  );
}

export default function StudioProject() {
  const router = useRouter();
  const { id } = router.query;
  const account = useAccount();
  const dark = useDarkTheme();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [openPath, setOpenPath] = useState("");
  const [buffers, setBuffers] = useState({}); // path -> { content, saved, base64?, type }
  const [view, setView] = useState("code");
  const [side, setSide] = useState("preview");
  const [status, setStatus] = useState("");
  const [error, setError] = useState(null);
  const [consoleLines, setConsoleLines] = useState([]);
  const [previewKey, setPreviewKey] = useState(0);
  const buffersRef = useRef(buffers);
  buffersRef.current = buffers;

  const load = useCallback(async () => {
    if (!id) return null;
    try {
      const r = await api(`/api/studio/projects/${id}`);
      setData(r);
      setLoadError(null);
      return r;
    } catch (e) {
      setLoadError(e);
      return null;
    }
  }, [id]);

  const openFile = useCallback(async (file) => {
    setOpenPath(file.path);
    setView(file.path.endsWith("scene.json") ? "visual" : "code");
    if (buffersRef.current[file.path]) return;
    try {
      const r = await api(`/api/studio/projects/${id}/file?path=${encodeURIComponent(file.path)}`);
      setBuffers((b) => ({ ...b, [file.path]: { content: r.content ?? null, saved: r.content ?? null, base64: r.base64, type: r.type } }));
    } catch (e) {
      setError(e);
    }
  }, [id]);

  useEffect(() => {
    if (!id || !account.user) return;
    setBuffers({});
    setOpenPath("");
    load().then((r) => {
      if (!r) return;
      const first = r.files.find((f) => f.path === "scene.json") || r.files.find((f) => f.path === r.project.entry) || r.files[0];
      if (first) openFile(first);
    });
  }, [id, account.user, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const role = data?.project.role;
  const canEdit = role === "owner" || role === "editor";
  const isOwner = role === "owner";
  const dirty = useMemo(() => new Set(Object.entries(buffers).filter(([, b]) => b.content !== null && b.content !== b.saved).map(([p]) => p)), [buffers]);

  const saveAll = useCallback(async () => {
    const pending = Object.entries(buffersRef.current).filter(([, b]) => b.content !== null && b.content !== b.saved);
    if (!pending.length || !canEdit) return;
    setStatus("Saving…");
    setError(null);
    try {
      await api(`/api/studio/projects/${id}/batch`, { method: "POST", body: { files: pending.map(([path, b]) => ({ path, content: b.content })) } });
      setBuffers((all) => {
        const next = { ...all };
        for (const [path, b] of pending) if (next[path]) next[path] = { ...next[path], saved: b.content };
        return next;
      });
      setStatus("Saved");
      setTimeout(() => setStatus((s) => (s === "Saved" ? "" : s)), 2000);
      load();
    } catch (e) {
      setStatus("");
      setError(e);
      throw e;
    }
  }, [id, canEdit, load]);

  // Autosave a few seconds after typing stops, and warn before leaving with unsaved work.
  useEffect(() => {
    if (!dirty.size || !canEdit) return undefined;
    const timer = setTimeout(() => saveAll().catch(() => {}), 4000);
    return () => clearTimeout(timer);
  }, [buffers, dirty.size, canEdit, saveAll]);
  useEffect(() => {
    const warn = (e) => { if (dirty.size) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.size]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); saveAll().catch(() => {}); }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); setSide("preview"); setPreviewKey((k) => k + 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveAll]);

  const setContent = useCallback((value) => {
    setBuffers((b) => (b[openPath] ? { ...b, [openPath]: { ...b[openPath], content: value } } : b));
  }, [openPath]);

  const newFile = async () => {
    const path = window.prompt("New file name (for example levels.js, styles/game.css or level2.json):");
    if (!path) return;
    try {
      await api(`/api/studio/projects/${id}/file`, { method: "PUT", body: { path, content: "" } });
      const r = await load();
      const file = r?.files.find((f) => f.path === path.replace(/^\/+/, "").replace(/\\/g, "/"));
      if (file) openFile(file);
    } catch (e) {
      setError(e);
    }
  };
  const upload = async (list) => {
    setError(null);
    for (const file of list) {
      setStatus("Uploading " + file.name + "…");
      try {
        if (file.size > data.quotas.maxUploadBytes) throw new Error(`${file.name} is larger than your ${formatBytes(data.quotas.maxUploadBytes)} upload limit.`);
        const folder = /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name) ? "assets/" : /\.(mp3|ogg|wav)$/i.test(file.name) ? "sounds/" : "";
        await api(`/api/studio/projects/${id}/file`, { method: "PUT", body: { path: folder + file.name.replace(/[^A-Za-z0-9._-]+/g, "-"), base64: await fileToBase64(file) } });
      } catch (e) {
        setError(e);
        break;
      }
    }
    setStatus("");
    load();
  };
  const rename = async (from) => {
    const to = window.prompt("Rename to:", from);
    if (!to || to === from) return;
    try {
      await saveAll();
      await api(`/api/studio/projects/${id}/rename`, { method: "POST", body: { from, to } });
      setBuffers((b) => { const next = { ...b }; if (next[from]) { next[to] = next[from]; delete next[from]; } return next; });
      if (openPath === from) setOpenPath(to);
      load();
    } catch (e) {
      setError(e);
    }
  };
  const remove = async (path) => {
    if (!window.confirm(`Delete ${path}? You can get it back by restoring an earlier version.`)) return;
    try {
      await api(`/api/studio/projects/${id}/file?path=${encodeURIComponent(path)}`, { method: "DELETE" });
      setBuffers((b) => { const next = { ...b }; delete next[path]; return next; });
      if (openPath === path) setOpenPath("");
      load();
    } catch (e) {
      setError(e);
    }
  };
  const reloadAll = async () => {
    setBuffers({});
    const r = await load();
    const file = r?.files.find((f) => f.path === openPath) || r?.files[0];
    setOpenPath("");
    if (file) openFile(file);
  };
  const applyAi = async (proposal) => {
    await saveAll();
    await api(`/api/studio/projects/${id}/batch`, { method: "POST", body: { files: proposal.files, deletes: proposal.deletes, snapshotLabel: "Before AI edit" } });
    await reloadAll();
    setSide("preview");
    setPreviewKey((k) => k + 1);
  };

  const assetUrl = useCallback((path) => {
    const b = buffersRef.current[path];
    if (b?.base64) return `data:${b.type};base64,${b.base64}`;
    const file = data?.files.find((f) => f.path === path);
    if (file && !b) openFile(file).catch(() => {});
    return "";
  }, [data, openFile]);

  if (account.loading) return <Loading />;
  if (!account.user) return <SignInPrompt what="use DigitBox Studio" />;
  if (loadError) return <div className="pf-page"><ErrorNote error={loadError} /><Link href="/studio">Back to Studio</Link></div>;
  if (!data) return <Loading label="Opening project…" />;

  const buffer = buffers[openPath];
  const isScene = openPath.endsWith("scene.json");
  const errors = consoleLines.filter((l) => l.level === "error").map((l) => l.text);

  return (
    <div className={"st-ide" + (dark ? " is-dark" : "")}>
      <Head><title>{data.project.name} · DigitBox Studio</title></Head>
      <header className="st-bar">
        <Link href="/studio" className="st-back" aria-label="Back to Studio"><Icon name="back" size={18} /></Link>
        <div className="st-title">
          <strong>{data.project.name}</strong>
          <span className="pf-muted">{role}{!canEdit && " · read only"}{data.game?.liveBuildId && ["published", "unlisted"].includes(data.game.status) ? " · live" : ""}</span>
        </div>
        <span className="st-status" aria-live="polite">{status || (dirty.size ? `${dirty.size} unsaved` : "All changes saved")}</span>
        {canEdit && <button type="button" className="pf-btn pf-btn-small" onClick={() => saveAll().catch(() => {})} disabled={!dirty.size}>Save</button>}
        <button type="button" className="pf-btn pf-btn-small pf-btn-primary" onClick={() => { setSide("preview"); setPreviewKey((k) => k + 1); }}><Icon name="play" size={16} /> Run</button>
      </header>
      {error && <div className="st-error"><ErrorNote error={error} /><button type="button" className="pf-link-btn" onClick={() => setError(null)}>Dismiss</button></div>}
      <div className="st-body">
        <FileTree files={data.files} openPath={openPath} dirty={dirty} onOpen={openFile} canEdit={canEdit} onNew={newFile} onUpload={upload} onRename={rename} onDelete={remove} entry={data.project.entry} />
        <main className="st-editor">
          {openPath ? (
            <>
              <div className="st-editor-head">
                <span>{openPath}</span>
                {isScene && (
                  <div className="pf-chip-row" role="tablist" aria-label="Editor mode">
                    <button type="button" role="tab" aria-selected={view === "visual"} className={"pf-chip" + (view === "visual" ? " is-active" : "")} onClick={() => setView("visual")}>Visual</button>
                    <button type="button" role="tab" aria-selected={view === "code"} className={"pf-chip" + (view === "code" ? " is-active" : "")} onClick={() => setView("code")}>Code</button>
                  </div>
                )}
              </div>
              {!buffer ? <Loading /> : buffer.content === null ? (
                <div className="st-binary">
                  {buffer.type?.startsWith("image/") ? <img src={`data:${buffer.type};base64,${buffer.base64}`} alt={openPath} /> : <p className="pf-muted">{buffer.type} file. Binary files can be replaced by uploading a new file with the same name.</p>}
                  <p className="pf-hint">Use it in code as <code>{JSON.stringify(openPath)}</code>.</p>
                </div>
              ) : isScene && view === "visual" ? (
                <SceneEditor text={buffer.content} onChange={setContent} assetUrl={assetUrl} readOnly={!canEdit} />
              ) : (
                <CodeEditor path={openPath} value={buffer.content} onChange={setContent} onSave={() => saveAll().catch(() => {})} readOnly={!canEdit} dark={dark} />
              )}
            </>
          ) : (
            <div className="st-preview-empty"><p>Choose a file to edit.</p></div>
          )}
        </main>
        <aside className="st-side">
          <div className="st-side-tabs" role="tablist" aria-label="Studio tools">
            {SIDE_TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={side === t.id} className={side === t.id ? "is-active" : ""} onClick={() => setSide(t.id)} title={t.label}>
                <Icon name={t.icon} size={16} /><span>{t.label}</span>
              </button>
            ))}
          </div>
          <div className="st-side-body">
            <div hidden={side !== "preview"}>
              <PreviewPanel projectId={id} viewerVip={data.viewerVip} consoleLines={consoleLines} setConsoleLines={setConsoleLines} onFlush={saveAll} refreshKey={previewKey} />
            </div>
            {side === "ai" && <AiPanel project={data.project} openPath={openPath} viewerVip={data.viewerVip} canEdit={canEdit} errors={errors} onApply={applyAi} />}
            {side === "publish" && <PublishPanel project={data.project} game={data.game} isOwner={isOwner} viewerVip={data.ownerVip} onChanged={load} beforePublish={saveAll} />}
            {side === "versions" && <VersionsPanel project={data.project} canEdit={canEdit} viewerVip={data.viewerVip} quotas={data.quotas} onRestored={reloadAll} />}
            {side === "share" && <SharePanel project={data.project} isOwner={isOwner} canEdit={canEdit} collaborators={data.collaborators} quotas={data.quotas} onChanged={load} />}
            {side === "analytics" && <AnalyticsPanel project={data.project} game={data.game} ownerVip={data.ownerVip} />}
            {side === "settings" && <SettingsPanel data={data} canEdit={canEdit} isOwner={isOwner} onChanged={load} />}
          </div>
        </aside>
      </div>
    </div>
  );
}
