import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { PageHeader } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";

export default function PartyHistoryPage({ kind }) {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  const list = kind === "supplier" ? "/purchase/suppliers" : "/sales/customers";

  useEffect(() => {
    api(`/parties/${id}`).then((r) => setRow(r.data)).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="text-red-100">{error}</div>;
  if (!row) return <div className="page-sub">Loading…</div>;
  const extra = row.extra && typeof row.extra === "object" ? row.extra : {};

  return (
    <div>
      <PageHeader title={row.name} subtitle={`${row.gstin || "No GSTIN"} · state ${row.stateCode || "—"}`} actions={<Link to={list} className="pill">Back to list</Link>} />
      <div className="grid md:grid-cols-3 gap-4 mb-4">
        <MagneticCard className="p-5"><div className="text-xs font-bold uppercase text-[var(--card-muted)]">Phone</div><div className="mt-2 font-bold">{row.phone || "—"}</div></MagneticCard>
        <MagneticCard className="p-5"><div className="text-xs font-bold uppercase text-[var(--card-muted)]">City</div><div className="mt-2 font-bold">{row.city || "—"}</div></MagneticCard>
        <MagneticCard className="p-5"><div className="text-xs font-bold uppercase text-[var(--card-muted)]">Terms</div><div className="mt-2 font-bold">{row.paymentTermsDays} days</div></MagneticCard>
      </div>
      <MagneticCard className="p-5">
        <h2 className="font-bold mb-3">Master fields</h2>
        <div className="form-grid text-sm">
          {[["GSTIN", row.gstin], ["PAN", row.pan], ["Email", row.email], ["Address", row.address], ...Object.entries(extra)]
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <div className="text-[11px] uppercase tracking-wide text-[var(--card-muted)] font-bold">{k}</div>
                <div className="font-medium">{String(v)}</div>
              </div>
            ))}
        </div>
      </MagneticCard>
    </div>
  );
}
