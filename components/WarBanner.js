import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "./Icon";

const DISMISS_KEY = "dbx-war-banner-dismissed";

// A slim strip at the top of the hub pages pointing to the Aerospace vs
// Quasoria vote. It renders after mount so a dismissed banner never flashes.
export default function WarBanner({ pathname }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let dismissed = false;
    try { dismissed = localStorage.getItem(DISMISS_KEY) === "1"; } catch (_) {}
    setShow(!dismissed);
  }, []);

  if (!show || pathname === "/misc/war") return null;

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch (_) {}
    setShow(false);
  }

  return (
    <div className="war-banner" role="region" aria-label="Aerospace vs Quasoria vote">
      <Link className="war-banner-link" href="/misc/war">
        <span className="war-banner-orb" aria-hidden="true" />
        <span className="war-banner-tag">VOTE</span>
        <span className="war-banner-text"><b>Aerospace</b> vs <b>Quasoria</b>: which client wins?</span>
        <span className="war-banner-go">Cast your vote<Icon name="chevron" size={14} /></span>
      </Link>
      <button type="button" className="war-banner-close" onClick={dismiss} aria-label="Hide this banner">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
