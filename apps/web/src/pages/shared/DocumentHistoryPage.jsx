import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, PageHeader, Status, idate, inr } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";
import { parseDocNotes } from "../../forms/catalog.js";

export default function DocumentHistoryPage({ title, path, listPath }) {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");

  async function load() {
    const r = await api(`${path}/${id}`);
    setRow(r.data);
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [id, path]);

  if (error) return <div className="text-red-100">{error}</div>;
  if (!row) return <div className="page-sub">Loading history…</div>;

  const parsed = parseDocNotes(row.notes);

  return (
    <div>
      <PageHeader
        title={row.number || title}
        subtitle={`${row.party?.name || ""} · ${idate(row.date)}`}
        actions={
          <>
            {row.status === "DRAFT" && (
              <Button onClick={async () => {
                if (!window.confirm("Confirm this document?")) return;
                try { await api(`${path}/${id}/confirm`, { method: "POST" }); await load(); } catch (e) { setError(e.message); }
              }}>Confirm</Button>
            )}
            <Link to={listPath} className="pill">Back to list</Link>
          </>
        }
      />
      <div className="flex gap-2 mb-4">
        <Status value={row.status} />
        <span className="crumb-chip">{inr(row.grandTotal ?? row.amount)}</span>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <MagneticCard className="p-5">
          <h2 className="font-bold mb-3">Timeline</h2>
          <div className="history-rail">
            <div className="history-item"><span className="history-dot" /><div><div className="font-semibold">Created</div><div className="text-xs text-[var(--card-muted)]">{idate(row.createdAt)}</div></div></div>
            <div className="history-item"><span className="history-dot" /><div><div className="font-semibold">Status {row.status}</div><div className="text-xs text-[var(--card-muted)]">Updated {idate(row.updatedAt)}</div></div></div>
            {parsed.memo && <div className="history-item"><span className="history-dot" /><div><div className="font-semibold">Memo</div><div className="text-xs text-[var(--card-muted)]">{parsed.memo}</div></div></div>}
          </div>
        </MagneticCard>
        <MagneticCard className="p-5">
          <h2 className="font-bold mb-3">Lines</h2>
          {(row.lines || []).map((l, i) => (
            <div key={l.id || i} className="flex justify-between text-sm py-2 border-b border-slate-900/8">
              <span>{l.hsnSac || "Item"} · qty {l.qty}</span>
              <span className="font-semibold">{inr(l.amount ?? l.rate)}</span>
            </div>
          ))}
        </MagneticCard>
      </div>
      {Object.keys(parsed.extra).length > 0 && (
        <MagneticCard className="p-5 mt-4">
          <h2 className="font-bold mb-3">Captured fields</h2>
          <div className="form-grid text-sm">
            {Object.entries(parsed.extra).filter(([, v]) => v !== "" && v != null).map(([k, v]) => (
              <div key={k}>
                <div className="text-[11px] uppercase tracking-wide text-[var(--card-muted)] font-bold">{k}</div>
                <div className="font-medium">{String(v)}</div>
              </div>
            ))}
          </div>
        </MagneticCard>
      )}
    </div>
  );
}
