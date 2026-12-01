import { useCallback, useEffect, useRef, useState } from "react";

/**
 * App-wide pop-ups: confirmation / input / message dialogs and toast notifications.
 *
 *   if (!(await confirmDialog({ title: "Cancel invoice?", tone: "danger" }))) return;
 *   const reason = await promptDialog({ title: "Reason", required: true });
 *   toast.success("Saved");
 *
 * The functions work from anywhere (also outside React) once <FeedbackProvider> is mounted.
 */

let host = null;

export function confirmDialog(opts) {
  const o = typeof opts === "string" ? { message: opts } : opts;
  if (!host) return Promise.resolve(window.confirm(o.message || o.title));
  return host.open({ kind: "confirm", ...o });
}

export function promptDialog(opts) {
  const o = typeof opts === "string" ? { title: opts } : opts;
  if (!host) return Promise.resolve(window.prompt(o.title || o.message, o.defaultValue || ""));
  return host.open({ kind: "prompt", ...o });
}

export function alertDialog(opts) {
  const o = typeof opts === "string" ? { message: opts } : opts;
  if (!host) { window.alert(o.message || o.title); return Promise.resolve(); }
  return host.open({ kind: "alert", ...o });
}

export function toast(message, opts = {}) {
  if (!message) return;
  if (!host) return;
  host.toast({ message, type: "info", ...opts });
}
toast.success = (m, o) => toast(m, { ...o, type: "success" });
toast.error = (m, o) => toast(m, { ...o, type: "error" });
toast.info = (m, o) => toast(m, { ...o, type: "info" });
toast.warning = (m, o) => toast(m, { ...o, type: "warning" });

const ICONS = {
  success: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  error: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5h.01" /></>,
  warning: <><path d="M12 3.5l9.5 16.5h-19z" /><path d="M12 10v4M12 17h.01" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.5h.01" /></>,
  danger: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  question: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 17h.01" /></>,
};

function Glyph({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name] || ICONS.info}
    </svg>
  );
}

function Dialog({ d, onClose }) {
  const [value, setValue] = useState(d.defaultValue || "");
  const [touched, setTouched] = useState(false);
  const inputRef = useRef(null);
  const okRef = useRef(null);
  const tone = d.tone || (d.kind === "alert" ? "info" : d.kind === "prompt" ? "info" : "question");
  const minLen = d.required ? Math.max(1, d.minLength || 1) : 0;
  const invalid = d.kind === "prompt" && value.trim().length < minLen;

  useEffect(() => {
    (d.kind === "prompt" ? inputRef.current : okRef.current)?.focus();
  }, [d]);

  function ok() {
    if (d.kind === "prompt") {
      setTouched(true);
      if (invalid) return;
      onClose(value.trim());
    } else onClose(true);
  }
  function cancel() {
    onClose(d.kind === "prompt" ? null : d.kind === "alert" ? undefined : false);
  }

  return (
    <div
      className="fb-scrim"
      onMouseDown={(e) => { if (e.target === e.currentTarget && d.kind !== "alert") cancel(); }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.stopPropagation(); cancel(); }
        if (e.key === "Enter" && !(e.target.tagName === "TEXTAREA" && !e.ctrlKey)) { e.preventDefault(); ok(); }
      }}
    >
      <div className={`fb-dialog tone-${tone}`} role="alertdialog" aria-modal="true" aria-labelledby="fb-title">
        <div className="fb-icon"><Glyph name={tone === "question" ? "question" : tone} /></div>
        <div className="fb-body">
          <h2 id="fb-title" className="fb-title">{d.title || (d.kind === "confirm" ? "Are you sure?" : "Notice")}</h2>
          {d.message && <div className="fb-message">{d.message}</div>}
          {d.kind === "prompt" && (
            <div className="mt-3">
              {d.label && <label className="!mb-1">{d.label}</label>}
              {d.multiline ? (
                <textarea ref={inputRef} rows={3} value={value} placeholder={d.placeholder} onChange={(e) => setValue(e.target.value)} onBlur={() => setTouched(true)} />
              ) : (
                <input ref={inputRef} type={d.inputType || "text"} value={value} placeholder={d.placeholder} onChange={(e) => setValue(e.target.value)} onBlur={() => setTouched(true)} />
              )}
              {touched && invalid && <div className="text-xs text-red-600 mt-1">{minLen > 1 ? `Enter at least ${minLen} characters` : "This is required"}</div>}
            </div>
          )}
        </div>
        <div className="fb-actions">
          {d.kind !== "alert" && <button type="button" className="pill" onClick={cancel}>{d.cancelText || "Cancel"}</button>}
          <button ref={okRef} type="button" className={`pill ${tone === "danger" ? "fb-danger" : "pill-dark"}`} onClick={ok}>
            {d.confirmText || (d.kind === "alert" ? "OK" : d.kind === "prompt" ? "Submit" : "Confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Toast({ t, onDismiss }) {
  const ms = t.duration ?? (t.type === "error" ? 6000 : 3500);
  useEffect(() => {
    const id = setTimeout(() => onDismiss(t.id), ms);
    return () => clearTimeout(id);
  }, [t.id, ms]);
  return (
    <div className={`fb-toast type-${t.type}`} role={t.type === "error" ? "alert" : "status"}>
      <span className="fb-toast-icon"><Glyph name={t.type} /></span>
      <div className="fb-toast-text">
        {t.title && <div className="font-bold">{t.title}</div>}
        <div>{t.message}</div>
      </div>
      <button type="button" className="fb-toast-x" aria-label="Dismiss" onClick={() => onDismiss(t.id)}>×</button>
      <i className="fb-toast-timer" style={{ animationDuration: `${ms}ms` }} />
    </div>
  );
}

export function FeedbackProvider({ children }) {
  const [dialogs, setDialogs] = useState([]);
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);

  const dismissToast = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  useEffect(() => {
    host = {
      open: (d) => new Promise((resolve) => {
        const id = ++seq.current;
        setDialogs((list) => [...list, { ...d, id, resolve }]);
      }),
      toast: (t) => {
        const id = ++seq.current;
        setToasts((list) => {
          // Same message twice in a row (e.g. a double click) → don't stack duplicates.
          if (list.some((x) => x.message === t.message && x.type === t.type)) return list;
          return [...list.slice(-4), { ...t, id }];
        });
      },
    };
    return () => { host = null; };
  }, []);

  function close(d, result) {
    setDialogs((list) => list.filter((x) => x.id !== d.id));
    d.resolve(result);
  }

  return (
    <>
      {children}
      {dialogs.map((d) => <Dialog key={d.id} d={d} onClose={(r) => close(d, r)} />)}
      <div className="fb-toasts" aria-live="polite">
        {toasts.map((t) => <Toast key={t.id} t={t} onDismiss={dismissToast} />)}
      </div>
    </>
  );
}
