import { useEffect, useState } from "react";

/** Fades out and removes the static loading screen from index.html. Safe to call more than once. */
export function hideBootLoader() {
  const el = document.getElementById("boot-loader");
  if (!el || el.dataset.hiding) return;
  el.dataset.hiding = "1";
  el.classList.add("hide");
  setTimeout(() => el.remove(), 600);
}

/** In-page loader shown while a screen fetches its data. */
export function PageLoader({ label = "Loading…", rows = 4 }) {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <div className="page-loader-head">
        <span className="spinner" aria-hidden="true" />
        <span className="text-sm font-semibold text-[var(--card-ink)]">{label}</span>
      </div>
      <div className="glass-card p-5 space-y-3" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skeleton" style={{ width: `${92 - i * 13}%` }} />
        ))}
      </div>
    </div>
  );
}

/** Thin bar at the top of the window while any server request is running (shown after 200 ms). */
export function TopProgress() {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let timer;
    const onBusy = (e) => {
      clearTimeout(timer);
      if (e.detail > 0) timer = setTimeout(() => setBusy(true), 200);
      else setBusy(false);
    };
    window.addEventListener("api:busy", onBusy);
    return () => { window.removeEventListener("api:busy", onBusy); clearTimeout(timer); };
  }, []);
  return <div className={`top-progress ${busy ? "on" : ""}`} aria-hidden="true"><i /></div>;
}
