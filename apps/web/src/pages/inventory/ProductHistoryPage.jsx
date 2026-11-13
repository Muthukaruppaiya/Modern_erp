import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { PageHeader, inr, idate } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";

export default function ProductHistoryPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/inventory/products/${id}`).then((r) => setRow(r.data)).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="text-red-100">{error}</div>;
  if (!row) return <div className="page-sub">Loading product history…</div>;

  const extra = row.extra && typeof row.extra === "object" ? row.extra : {};

  return (
    <div>
      <PageHeader
        title={row.name}
        subtitle={`${row.sku} · HSN ${row.hsnSac || "—"} · ${row.uom?.code || ""}`}
        actions={<Link to="/inventory/products" className="pill">All products</Link>}
      />
      <div className="grid lg:grid-cols-3 gap-4 mb-5">
        <MagneticCard className="p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--card-muted)]">Sale</div>
          <div className="text-2xl font-extrabold mt-2">{inr(row.salePrice)}</div>
        </MagneticCard>
        <MagneticCard className="p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--card-muted)]">Purchase</div>
          <div className="text-2xl font-extrabold mt-2">{inr(row.purchasePrice)}</div>
        </MagneticCard>
        <MagneticCard className="p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--card-muted)]">GST</div>
          <div className="text-2xl font-extrabold mt-2">{row.taxRate?.name || "—"}</div>
        </MagneticCard>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <MagneticCard className="p-5">
          <h2 className="font-bold mb-3">Stock by warehouse</h2>
          <div className="history-rail">
            {(row.stocks || []).length === 0 && <p className="text-sm text-[var(--card-muted)]">No stock yet.</p>}
            {(row.stocks || []).map((s) => (
              <div key={s.id} className="history-item">
                <span className="history-dot" />
                <div>
                  <div className="font-semibold">{s.warehouse?.name}</div>
                  <div className="text-xs text-[var(--card-muted)]">On hand {s.qtyOnHand} · reserved {s.qtyReserved}</div>
                </div>
              </div>
            ))}
          </div>
        </MagneticCard>
        <MagneticCard className="p-5">
          <h2 className="font-bold mb-3">Ledger history</h2>
          <div className="history-rail">
            {(row.ledgers || []).length === 0 && <p className="text-sm text-[var(--card-muted)]">No movements yet.</p>}
            {(row.ledgers || []).map((l) => (
              <div key={l.id} className="history-item">
                <span className="history-dot" />
                <div>
                  <div className="font-semibold">{l.txnType} · {l.qtyDelta}</div>
                  <div className="text-xs text-[var(--card-muted)]">{l.warehouse?.name} · {idate(l.createdAt)}</div>
                </div>
              </div>
            ))}
          </div>
        </MagneticCard>
      </div>
      {Object.keys(extra).length > 0 && (
        <MagneticCard className="p-5 mt-4">
          <h2 className="font-bold mb-3">Master fields</h2>
          <div className="form-grid text-sm">
            {Object.entries(extra).filter(([, v]) => v !== "" && v != null).map(([k, v]) => (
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
