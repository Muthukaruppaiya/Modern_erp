import { formatIndianDate, formatInr } from "@erp/shared";
import { useRef } from "react";
import { Icon } from "./Icons.jsx";
import { exportTableElement } from "../services/xlsx.js";
import { toast } from "./Feedback.jsx";

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-sub max-w-2xl">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function Button({ children, variant = "primary", className = "", ...props }) {
  const cls = {
    primary: "pill pill-dark",
    glass: "pill",
    danger: "pill !bg-rose-500 !border-rose-400/40 text-white",
    ghost: "bg-transparent text-[#0f2744]/70 hover:bg-white/60 rounded-full px-3 py-2 text-sm",
  }[variant];
  return (
    <button className={`inline-flex items-center gap-2 ${cls} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({ children, className = "" }) {
  return <div className={`glass-card p-5 ${className}`}>{children}</div>;
}

export function Table({ columns, rows, onRowClick, sortKey, sortDir, onSort, className = "glass-card", exportName, exportable = true }) {
  const ref = useRef(null);
  function exportExcel() {
    const title = exportName || document.querySelector(".page-title")?.textContent?.trim() || "export";
    const n = exportTableElement(ref.current, `${title} ${new Date().toISOString().slice(0, 10)}`);
    toast.success(`Exported ${n} row${n === 1 ? "" : "s"} to Excel`);
  }
  return (
    <div className="table-wrap">
    <div className={`overflow-auto ${className}`}>
      <table ref={ref} className="data-table min-w-full text-sm">
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                className={`text-left whitespace-nowrap ${onSort ? "cursor-pointer select-none" : ""}`}
                onClick={() => onSort?.(c.key)}
              >
                {c.label}
                {sortKey === c.key ? <span className="ml-1 opacity-70">{sortDir === "asc" ? "↑" : "↓"}</span> : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className="px-4 py-14 text-center text-[var(--card-muted)]" colSpan={columns.length}>
                <div className="text-sm font-semibold text-[var(--card-ink)]">No records yet</div>
                <div className="text-xs mt-1">Create the first one from the button above.</div>
              </td>
            </tr>
          )}
          {rows.map((row, i) => (
            <tr
              key={row.id || i}
              className={onRowClick ? "cursor-pointer" : ""}
              onClick={() => onRowClick?.(row)}
            >
              {columns.map((c) => (
                <td key={c.key} className="whitespace-nowrap align-middle text-[var(--card-ink)]">
                  {c.render ? c.render(row) : row[c.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
      {exportable && rows.length > 0 && (
        <div className="table-foot">
          <span>{rows.length} row{rows.length === 1 ? "" : "s"}</span>
          <button type="button" className="table-export" onClick={exportExcel} title="Download as an Excel file">
            <Icon name="download" size={13} /> Excel
          </button>
        </div>
      )}
    </div>
  );
}

export function Modal({ title, children, onClose, wide }) {
  return (
    <div className="modal-scrim fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b1c2c]/55 backdrop-blur-md">
      <div className={`modal-card glass-card w-full ${wide ? "max-w-5xl" : "max-w-2xl"} max-h-[92vh] overflow-auto`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-900/8">
          <h2 className="font-semibold text-[var(--card-ink)] tracking-tight">{title}</h2>
          <Button variant="ghost" className="!text-[var(--card-ink)] !px-3" onClick={onClose}>✕</Button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, className = "" }) {
  return (
    <div className={className}>
      <label>{label}</label>
      {children}
    </div>
  );
}

export function Status({ value }) {
  const map = {
    DRAFT: "bg-slate-500/12 text-slate-700",
    CONFIRMED: "bg-emerald-500/12 text-emerald-800",
    CANCELLED: "bg-red-500/12 text-red-700",
    PARTIAL: "bg-amber-500/12 text-amber-800",
    RELEASED: "bg-sky-500/12 text-sky-800",
    IN_PROGRESS: "bg-indigo-500/12 text-indigo-800",
    DONE: "bg-emerald-500/12 text-emerald-800",
    IN: "bg-sky-500/12 text-sky-800",
    OUT: "bg-emerald-500/12 text-emerald-800",
    FINALIZED: "bg-indigo-500/12 text-indigo-800",
    PAID: "bg-emerald-500/12 text-emerald-800",
    PENDING: "bg-amber-500/12 text-amber-800",
    "AWAITING APPROVAL": "bg-amber-500/15 text-amber-800",
    "ON RFQ": "bg-indigo-500/12 text-indigo-800",
    ORDERED: "bg-emerald-500/12 text-emerald-800",
    SENT: "bg-sky-500/12 text-sky-800",
    WAITING: "bg-amber-500/12 text-amber-800",
    "CHANGES ASKED": "bg-amber-500/15 text-amber-800",
    DECLINED: "bg-slate-500/12 text-slate-700",
    QUOTED: "bg-indigo-500/12 text-indigo-800",
    APPROVED: "bg-emerald-500/12 text-emerald-800",
    REJECTED: "bg-red-500/12 text-red-700",
    ACCEPTED: "bg-emerald-500/12 text-emerald-800",
    PASSED: "bg-emerald-500/12 text-emerald-800",
    FAILED: "bg-red-500/12 text-red-700",
    "UNDER QC": "bg-amber-500/12 text-amber-800",
    EXPIRED: "bg-red-500/12 text-red-700",
    EXPIRING: "bg-amber-500/12 text-amber-800",
    OVER: "bg-red-500/12 text-red-700",
    NEAR: "bg-amber-500/12 text-amber-800",
    OK: "bg-emerald-500/12 text-emerald-800",
    BEHIND: "bg-amber-500/12 text-amber-800",
    ACTIVE: "bg-emerald-500/12 text-emerald-800",
    RESIGNED: "bg-slate-500/12 text-slate-700",
    TERMINATED: "bg-red-500/12 text-red-700",
    RETIRED: "bg-slate-500/12 text-slate-700",
    ABSCONDED: "bg-red-500/12 text-red-700",
  };
  return (
    <span className={`status-pill ${map[value] || "bg-slate-100"}`}>
      <i />
      {value}
    </span>
  );
}

export function inr(v) {
  return formatInr(v);
}

export function idate(v) {
  return formatIndianDate(v);
}

export function ErrorText({ error }) {
  if (!error) return null;
  return <div className="mb-3 text-sm text-red-100 bg-red-500/20 border border-red-300/30 rounded-xl px-3 py-2">{error}</div>;
}

export function Toolbar({ search, onSearch, children }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <div className="relative flex-1 min-w-[200px]">
        <span className="absolute left-3 top-2.5 text-slate-400"><Icon name="search" size={16} /></span>
        <input className="pl-9" placeholder="Search records…" value={search} onChange={(e) => onSearch(e.target.value)} />
      </div>
      {children}
    </div>
  );
}
