import { Field } from "../components/ui.jsx";
import { Link } from "react-router-dom";

function optionList(f, lookups) {
  if (f.type === "lookup") return lookups.lists?.[f.lookup] || [];
  if (f.options) return f.options.map((o) => (typeof o === "string" ? { value: o, label: o || "—" } : o));
  return [];
}

export function renderField(f, form, setForm, lookups = {}) {
  const val = form[f.key] ?? "";
  const on = (v) => setForm((prev) => ({ ...prev, [f.key]: v }));
  let control;
  if (f.type === "select" || f.type === "lookup") {
    const opts = optionList(f, lookups);
    control = (
      <select required={f.required} value={val} onChange={(e) => on(e.target.value)}>
        <option value="">{f.placeholder || "Select"}</option>
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  } else if (f.type === "textarea") {
    control = <textarea rows={3} value={val} onChange={(e) => on(e.target.value)} />;
  } else if (f.type === "uom") {
    control = (
      <select required={f.required} value={val} onChange={(e) => on(e.target.value)}>
        {(lookups.uoms || []).map((u) => <option key={u.id} value={u.id}>{u.code} — {u.name}</option>)}
      </select>
    );
  } else if (f.type === "tax") {
    control = (
      <select required={f.required} value={val} onChange={(e) => on(e.target.value)}>
        {(lookups.taxes || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    );
  } else if (f.type === "category") {
    control = (
      <select value={val} onChange={(e) => on(e.target.value)}>
        <option value="">None</option>
        {(lookups.cats || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    );
  } else if (f.type === "role") {
    control = (
      <select required={f.required} value={val} onChange={(e) => on(e.target.value)}>
        <option value="">Select</option>
        {(lookups.roles || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    );
  } else if (f.type === "qcTemplate") {
    control = (
      <select value={val} onChange={(e) => on(e.target.value)}>
        <option value="">None</option>
        {(lookups.qcTemplates || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    );
  } else if (f.type === "warehouse") {
    control = (
      <select required={f.required} value={val} onChange={(e) => on(e.target.value)}>
        <option value="">Select</option>
        {(lookups.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.code ? `${w.code} · ` : ""}{w.name}</option>)}
      </select>
    );
  } else if (f.type === "branch") {
    control = (
      <select value={val} onChange={(e) => on(e.target.value)}>
        <option value="">Select</option>
        {(lookups.branches || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    );
  } else {
    control = (
      <input
        type={f.type === "password" ? "password" : f.type === "date" ? "date" : f.type === "number" ? "number" : "text"}
        required={f.required}
        placeholder={f.placeholder}
        value={val}
        onChange={(e) => on(e.target.value)}
      />
    );
  }
  return (
    <Field key={f.key} label={f.label} className={f.span ? "span-all" : ""}>
      {control}
    </Field>
  );
}

export function FormWorkspace({ title, subtitle, backTo, backLabel = "Back to list", onSubmit, saving, children, error }) {
  return (
    <form onSubmit={onSubmit} className="pb-8">
      <div className="mb-5">
        <Link to={backTo} className="crumb-chip inline-flex mb-3 no-underline">{backLabel}</Link>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-sub">{subtitle}</p>}
      </div>
      {error && <div className="mb-3 text-sm text-red-100 bg-red-500/20 border border-red-300/30 rounded-xl px-3 py-2">{error}</div>}
      {children}
      <div className="form-dock">
        <Link to={backTo} className="pill">Cancel</Link>
        <button type="submit" className="pill pill-dark" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}

export function SectionCard({ title, children }) {
  return (
    <section className="form-section">
      <h3>{title}</h3>
      <div className="glass-card p-5">
        <div className="form-grid">{children}</div>
      </div>
    </section>
  );
}
