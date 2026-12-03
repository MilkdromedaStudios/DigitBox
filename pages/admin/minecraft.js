import Head from "next/head";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getCloudAuthToken } from "../../lib/account";

// /admin/minecraft: review the Eaglercraft builds visitors submit from the
// Minecraft page. Only approved builds are listed publicly. Every action is
// checked on the server too (pages/api/admin/minecraft/submissions.js).

const CATEGORIES = ["Vanilla", "WASM", "Clients", "Modpacks", "Classic"];
const FILTERS = ["pending", "approved", "rejected", "all"];

async function api(path, { method = "GET", json } = {}) {
  const response = await fetch("/api/admin/minecraft/submissions" + path, {
    method,
    headers: { Authorization: "Bearer " + getCloudAuthToken(), ...(json ? { "Content-Type": "application/json" } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload.error || "Something went wrong. Try again."), { status: response.status });
  return payload;
}

function formatSize(bytes) {
  if (!bytes) return "size unknown";
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
}

function Submission({ item, onChange, onDelete, busy }) {
  const [category, setCategory] = useState(item.category);
  return (
    <article className="card admin-mc-card">
      <div className="admin-mc-head">
        <h3>{item.name}</h3>
        <span className={"admin-mc-status admin-mc-" + item.status}>{item.status}</span>
      </div>
      <p className="post-meta">
        {item.author ? "By " + item.author + " · " : ""}
        {formatSize(item.size)} · sent {new Date(item.createdAt).toLocaleString()}
        {item.reviewedBy ? " · reviewed by " + item.reviewedBy : ""}
      </p>
      {item.description ? <p>{item.description}</p> : null}
      <p className="admin-mc-links">
        <a className="text-link" href={item.sourceUrl} target="_blank" rel="noreferrer">Submitted link ↗</a>
        {" · "}
        <a className="text-link" href={item.url} target="_blank" rel="noreferrer">Pinned file ↗</a>
        {item.contact ? <> · Contact: <span>{item.contact}</span></> : null}
      </p>
      <div className="admin-mc-actions">
        <label>
          Category{" "}
          <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={busy}>
            {CATEGORIES.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        {item.status !== "approved" ? (
          <button type="button" className="auth-btn action-btn" disabled={busy} onClick={() => onChange(item.id, { status: "approved", category })}>Approve</button>
        ) : category !== item.category ? (
          <button type="button" className="auth-btn action-btn" disabled={busy} onClick={() => onChange(item.id, { category })}>Save category</button>
        ) : null}
        {item.status !== "rejected" ? (
          <button type="button" className="auth-btn" disabled={busy} onClick={() => onChange(item.id, { status: "rejected" })}>{item.status === "approved" ? "Unpublish" : "Reject"}</button>
        ) : null}
        {item.status === "approved" ? (
          <a className="auth-btn" href={"/projects/minecraft/community/" + encodeURIComponent(item.id)} target="_blank" rel="noreferrer">Open on site ↗</a>
        ) : null}
        <button type="button" className="auth-btn" disabled={busy} onClick={() => onDelete(item)}>Delete</button>
      </div>
    </article>
  );
}

export default function AdminMinecraftPage() {
  const [state, setState] = useState({ loading: true, error: "", items: [] });
  const [filter, setFilter] = useState("pending");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    try {
      const { submissions } = await api("");
      setState({ loading: false, error: "", items: submissions || [] });
    } catch (error) {
      setState({ loading: false, error: error.status === 401 || error.status === 403 ? "Only admins can review submissions. Sign in with an admin account." : error.message, items: [] });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function change(id, changes) {
    setBusyId(id);
    try {
      const { submission } = await api("?id=" + encodeURIComponent(id), { method: "PATCH", json: changes });
      setState((current) => ({ ...current, items: current.items.map((item) => (item.id === id ? submission : item)) }));
    } catch (error) {
      window.alert(error.message);
    } finally {
      setBusyId("");
    }
  }

  async function remove(item) {
    if (!window.confirm("Delete “" + item.name + "” for good? This can't be undone.")) return;
    setBusyId(item.id);
    try {
      await api("?id=" + encodeURIComponent(item.id), { method: "DELETE" });
      setState((current) => ({ ...current, items: current.items.filter((entry) => entry.id !== item.id) }));
    } catch (error) {
      window.alert(error.message);
    } finally {
      setBusyId("");
    }
  }

  const counts = Object.fromEntries(FILTERS.map((name) => [name, name === "all" ? state.items.length : state.items.filter((item) => item.status === name).length]));
  const shown = filter === "all" ? state.items : state.items.filter((item) => item.status === filter);

  return (
    <>
      <Head>
        <title>Minecraft submissions | DigitBox admin</title>
        <meta name="robots" content="noindex" />
      </Head>
      <div className="content admin-shell">
        <section className="admin-hero">
          <h1>Minecraft submissions</h1>
          <p className="post-meta">
            Builds sent from the <Link className="text-link" href="/projects/minecraft#mc-submit">Minecraft page</Link>. Approved builds appear in its library under Community.
            Each link is pinned to the commit that was submitted, so what you approve can&apos;t change later.
          </p>
        </section>
        <div className="admin-mc-filters" role="group" aria-label="Filter submissions">
          {FILTERS.map((name) => (
            <button key={name} type="button" className={"auth-btn" + (filter === name ? " action-btn" : "")} aria-pressed={filter === name} onClick={() => setFilter(name)}>
              {name[0].toUpperCase() + name.slice(1)} ({counts[name]})
            </button>
          ))}
          <button type="button" className="auth-btn" onClick={load}>Refresh</button>
        </div>
        {state.loading ? <p>Loading submissions…</p> : state.error ? <p role="alert">{state.error}</p> : shown.length ? (
          <div className="admin-mc-list">
            {shown.map((item) => <Submission key={item.id + item.updatedAt} item={item} onChange={change} onDelete={remove} busy={busyId === item.id} />)}
          </div>
        ) : <p>No {filter === "all" ? "" : filter + " "}submissions.</p>}
      </div>
      <style jsx>{`
        .admin-mc-filters { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0; }
        .admin-mc-list { display: grid; gap: 14px; }
        :global(.admin-mc-card) { display: flex; flex-direction: column; gap: 8px; }
        :global(.admin-mc-head) { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
        :global(.admin-mc-head h3) { margin: 0; overflow-wrap: anywhere; }
        :global(.admin-mc-status) { font-size: 12px; font-weight: 800; text-transform: uppercase; padding: 4px 9px; border-radius: 999px; background: #8885; }
        :global(.admin-mc-pending) { background: #f5a62340; }
        :global(.admin-mc-approved) { background: #43b04a40; }
        :global(.admin-mc-rejected) { background: #d9534f40; }
        :global(.admin-mc-links) { overflow-wrap: anywhere; }
        :global(.admin-mc-actions) { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      `}</style>
    </>
  );
}
