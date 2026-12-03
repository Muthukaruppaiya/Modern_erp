import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, Field, PageHeader, Status, Table, inr, idate } from "../../components/ui.jsx";
import { toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { parseQcParams } from "./ProductFormPage.jsx";
import { useBundle } from "../../hooks/useBundle.js";

const MODE_LABEL = { NONE: "Quantity only", BATCH: "Batch / lot", SERIAL: "Serial per unit" };

/** Batch / serial / expiry / QC settings of a product, editable in place. */
function TrackingCard({ row, onSaved }) {
  const { has } = useAuth();
  const { bundle } = useBundle();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState(null);
  const begin = () => {
    setF({
      trackingMode: row.trackingMode, hasExpiry: row.hasExpiry, shelfLifeDays: row.shelfLifeDays || "", qcRequired: row.qcRequired, qcTemplateId: row.qcTemplateId || "",
      qcText: (Array.isArray(row.qcParams) ? row.qcParams : []).map((p) => `${p.name}${p.spec ? ` | ${p.spec}` : ""}`).join("\n"),
    });
    setEdit(true);
  };
  async function save() {
    try {
      await api(`/inventory/products/${row.id}/tracking`, {
        method: "PATCH", silent: true,
        body: { trackingMode: f.trackingMode, hasExpiry: f.hasExpiry, shelfLifeDays: f.shelfLifeDays ? Number(f.shelfLifeDays) : null, qcRequired: f.qcRequired, qcParams: parseQcParams(f.qcText), qcTemplateId: f.qcTemplateId || null },
      });
      toast.success("Tracking settings saved");
      setEdit(false);
      onSaved();
    } catch (e) { toast.error(e.message); }
  }
  return (
    <MagneticCard className="p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-bold">Batch, expiry & quality</h2>
        {!edit && has("inventory.manage") && <button type="button" className="pill !py-1 !text-xs" onClick={begin}>Edit</button>}
      </div>
      {!edit ? (
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div><div className="text-[11px] uppercase font-bold text-[var(--card-muted)]">Tracked by</div><b>{MODE_LABEL[row.trackingMode]}</b></div>
          <div><div className="text-[11px] uppercase font-bold text-[var(--card-muted)]">Expiry</div><b>{row.hasExpiry ? `Yes${row.shelfLifeDays ? ` · shelf life ${row.shelfLifeDays} days` : ""}` : "No"}</b></div>
          <div className="col-span-2"><div className="text-[11px] uppercase font-bold text-[var(--card-muted)]">Quality check</div>
            <b>{row.qcRequired ? "Required on receipt" : "Not required"}</b>
            {row.qcRequired && Array.isArray(row.qcParams) && row.qcParams.length > 0 && <div className="text-xs mt-1">{row.qcParams.map((p) => `${p.name}${p.spec ? ` (${p.spec})` : ""}`).join(" · ")}</div>}
            <div className="text-xs mt-1">Default QC form: <b>{(bundle.qcTemplates || []).find((t) => t.id === row.qcTemplateId)?.name || "none"}</b></div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label="Track stock by">
            <select value={f.trackingMode} onChange={(e) => setF({ ...f, trackingMode: e.target.value })}>{Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Has expiry"><select value={f.hasExpiry ? "1" : "0"} onChange={(e) => setF({ ...f, hasExpiry: e.target.value === "1" })}><option value="0">No</option><option value="1">Yes</option></select></Field>
            <Field label="Shelf life (days)"><input type="number" min="1" value={f.shelfLifeDays} onChange={(e) => setF({ ...f, shelfLifeDays: e.target.value })} /></Field>
          </div>
          <Field label="Default QC form (used when the PO line has none)">
            <select value={f.qcTemplateId} onChange={(e) => setF({ ...f, qcTemplateId: e.target.value })}><option value="">None</option>{(bundle.qcTemplates || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </Field>
          <Field label="Quality check on receipt"><select value={f.qcRequired ? "1" : "0"} onChange={(e) => setF({ ...f, qcRequired: e.target.value === "1" })}><option value="0">Not required</option><option value="1">Required — hold stock until passed</option></select></Field>
          {f.qcRequired && <Field label="Checklist (parameter | specification, one per line)"><textarea rows={3} value={f.qcText} onChange={(e) => setF({ ...f, qcText: e.target.value })} /></Field>}
          <div className="flex gap-2"><Button type="button" onClick={save}>Save</Button><Button type="button" variant="ghost" onClick={() => setEdit(false)}>Cancel</Button></div>
        </div>
      )}
    </MagneticCard>
  );
}
import { MagneticCard } from "../../components/Interactive.jsx";
import { PageLoader } from "../../components/Loading.jsx";

export default function ProductHistoryPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  const [lots, setLots] = useState([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    api(`/inventory/products/${id}`).then((r) => setRow(r.data)).catch((e) => setError(e.message));
    api(`/inventory/lots?productId=${id}`).then((r) => setLots(r.data)).catch(() => setLots([]));
  }, [id, tick]);

  if (error) return <div className="text-red-100">{error}</div>;
  if (!row) return <PageLoader label="Loading product history…" />;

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
      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <TrackingCard row={row} onSaved={() => setTick((t) => t + 1)} />
        <MagneticCard className="p-5">
          <h2 className="font-bold mb-3">Stock lots on hand ({lots.length})</h2>
          {lots.length === 0 ? <p className="text-sm text-[var(--card-muted)]">No stock.</p> : (
            <div className="max-h-64 overflow-auto">
              <Table exportName={`${row.name} lots`} rows={lots} columns={[
                { key: "batch", label: row.trackingMode === "SERIAL" ? "Serial" : "Batch", render: (l) => l.serialNo || l.batchNo || "—" },
                { key: "wh", label: "Warehouse", render: (l) => l.warehouse?.name },
                { key: "qty", label: "Qty", render: (l) => l.qtyOnHand },
                { key: "exp", label: "Expiry", render: (l) => (l.expiryDate ? <span className={`exp-${l.expiry}`}>{idate(l.expiryDate)}</span> : "—") },
                { key: "qc", label: "QC", render: (l) => <Status value={l.qcStatus} /> },
                { key: "cost", label: "Cost", render: (l) => inr(l.unitCost) },
              ]} />
            </div>
          )}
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
                  <div className="text-xs text-[var(--card-muted)]">On hand {s.qtyOnHand} · average cost {inr(s.avgCost)}</div>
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
                  <div className="font-semibold">{l.txnType} · {l.qtyDelta} <span className="font-normal text-xs opacity-70">· {inr(Math.abs(Number(l.value || 0)))}</span></div>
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
