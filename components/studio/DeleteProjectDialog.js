import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import { ErrorNote } from "../platform/UI";
import { api, formatBytes } from "../../lib/platformClient";

// Confirms and deletes a Studio project (and its published game). A project
// with a live game needs its name typed first, so a player-facing game can't
// be taken down by one stray click.
export default function DeleteProjectDialog({ project, onClose, onDeleted }) {
  const live = project.game && ["published", "unlisted"].includes(project.game.status);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const cancelRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    (live ? inputRef.current : cancelRef.current)?.focus();
    const onKey = (event) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, busy, onClose]);

  const ready = !live || typed.trim() === project.name.trim();
  const submit = async (event) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api(`/api/studio/projects/${project.id}`, { method: "DELETE" });
      onDeleted(result);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  return (
    <div className="pf-modal" role="dialog" aria-modal="true" aria-labelledby="st-delete-title" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="pf-modal-card st-delete-dialog" onSubmit={submit}>
        <div className="st-delete-icon" aria-hidden="true"><Icon name="trash" size={22} /></div>
        <h2 id="st-delete-title">Delete “{project.name}”?</h2>
        <p>This permanently deletes the project, its files and every saved version{project.game ? ", and takes its game off DigitBox" : ""}. It can't be undone.</p>
        {live && (
          <p className="pf-note st-delete-live">
            <span><strong>This game is live.</strong> Players will no longer be able to open it or its page.</span>
          </p>
        )}
        {live && (
          <label className="pf-field">
            <span>Type <strong>{project.name}</strong> to confirm</span>
            <input ref={inputRef} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} disabled={busy} />
          </label>
        )}
        <ErrorNote error={error} />
        <div className="pf-row-end">
          <button ref={cancelRef} type="button" className="pf-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="pf-btn pf-btn-danger" disabled={!ready || busy}>
            <Icon name="trash" size={16} /> {busy ? "Deleting…" : "Delete forever"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function deletedMessage(name, result) {
  return `Deleted “${name}”.` + (result?.freed ? ` ${formatBytes(result.freed)} of storage freed.` : "");
}
