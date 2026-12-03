import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { confirmDialog, promptDialog, toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { Icon } from "../../components/Icons.jsx";
import { QuoteSendCard } from "../sales/QuotationShare.jsx";
import { Button, PageHeader, Status, idate, inr } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";
import { parseDocNotes } from "../../forms/catalog.js";
import { PageLoader } from "../../components/Loading.jsx";

/** API path → printable kind (see /print/:kind/:id). */
export const PRINT_KIND = {
  "/sales/invoices": "sales-invoice", "/sales/quotations": "quotation", "/sales/orders": "sales-order", "/sales/returns": "sales-return",
  "/purchase/orders": "purchase-order", "/purchase/grns": "grn", "/purchase/invoices": "purchase-invoice", "/purchase/returns": "purchase-return",
  "/sales/payments": "receipt", "/purchase/payments": "payment",
};

export default function DocumentHistoryPage({ title, path, listPath }) {
  const { has } = useAuth();
  const [poLimit, setPoLimit] = useState(0);
  const isPo = path === "/purchase/orders";
  useEffect(() => {
    if (isPo) api("/company/settings").then((r) => setPoLimit(Number(r.data.approval.poLimit || 0))).catch(() => {});
  }, [isPo]);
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

  if (error && !row) return <div className="text-red-100">{error}</div>;
  if (!row) return <PageLoader label="Loading history…" />;

  const parsed = parseDocNotes(row.notes);

  return (
    <div>
      <PageHeader
        title={row.number || title}
        subtitle={`${row.party?.name || ""} · ${idate(row.date)}`}
        actions={
          <>
            {PRINT_KIND[path] && (
              <Link to={`/print/${PRINT_KIND[path]}/${row.id}`} className="pill"><Icon name="printer" size={15} /> Print / PDF</Link>
            )}
            {isPo && row.status === "DRAFT" && poLimit > 0 && Number(row.grandTotal) > poLimit && row.approvalStatus !== "PENDING" && row.approvalStatus !== "APPROVED" && (
              <Button variant="glass" onClick={async () => {
                try { await api(`${path}/${id}/submit`, { method: "POST", silent: true }); toast.success("Sent for approval"); await load(); } catch (e) { toast.error(e.message); }
              }}>Send for approval</Button>
            )}
            {isPo && row.status === "DRAFT" && row.approvalStatus === "PENDING" && has("purchase.approve") && (
              <>
                <Button onClick={async () => {
                  if (!(await confirmDialog({ title: `Approve ${row.number}?`, message: `Approving confirms this purchase order for ${inr(row.grandTotal)}.`, confirmText: "Approve & confirm" }))) return;
                  try { await api(`${path}/${id}/approve`, { method: "POST", body: {}, silent: true }); toast.success("Approved and confirmed"); await load(); } catch (e) { toast.error(e.message); }
                }}>Approve</Button>
                <Button variant="danger" onClick={async () => {
                  const note = await promptDialog({ title: `Reject ${row.number}?`, message: "Tell the requester why — they can edit and resubmit.", placeholder: "Reason", confirmText: "Reject" });
                  if (!note) return;
                  try { await api(`${path}/${id}/reject`, { method: "POST", body: { note }, silent: true }); toast.success("Rejected"); await load(); } catch (e) { toast.error(e.message); }
                }}>Reject</Button>
              </>
            )}
            {row.status === "DRAFT" && row.approvalStatus !== "PENDING" && (
              <Button onClick={async () => {
                if (!(await confirmDialog({ title: `Confirm ${row.number}?`, message: "Stock and ledger entries are posted on confirmation.", confirmText: "Confirm" }))) return;
                try { await api(`${path}/${id}/confirm`, { method: "POST" }); await load(); } catch (e) { setError(e.message); }
              }}>Confirm</Button>
            )}
            {(row.status === "DRAFT" || row.status === "CONFIRMED") && (
              <Button variant="danger" onClick={async () => {
                if (!(await confirmDialog({ title: `Cancel ${row.number}?`, message: "Stock movements and ledger postings will be reversed. This cannot be undone.", tone: "danger", confirmText: "Cancel document", cancelText: "Keep" }))) return;
                try { await api(`${path}/${id}/cancel`, { method: "POST" }); await load(); } catch (e) { setError(e.message); }
              }}>Cancel</Button>
            )}
            <Link to={listPath} className="pill">Back to list</Link>
          </>
        }
      />
      <div className="flex gap-2 mb-4">
        <Status value={row.status} />
        {row.approvalStatus && <span title={row.approvalNote || ""}><Status value={row.approvalStatus === "PENDING" ? "AWAITING APPROVAL" : row.approvalStatus} /></span>}
        {row.approvalNote && <span className="crumb-chip">“{row.approvalNote}”</span>}
        <span className="crumb-chip">{inr(row.grandTotal ?? row.amount)}</span>
        {row.paidAmount != null && <span className="crumb-chip">Paid {inr(row.paidAmount)} · Due {inr(Number(row.grandTotal) - Number(row.paidAmount))}</span>}
        {row.account && <span className="crumb-chip">{row.account.name}</span>}
        {row.reference && <span className="crumb-chip">Ref {row.reference}</span>}
        {Number(row.tdsAmount) > 0 && <span className="crumb-chip">TDS {Number(row.tdsRate)}% · {inr(row.tdsAmount)} deducted</span>}
        {Number(row.tcsAmount) > 0 && <span className="crumb-chip">TCS {Number(row.tcsRate)}% · {inr(row.tcsAmount)}</span>}
        {(row.qc || []).map((q) => (
          <Link key={q.id} to={`/qc/${q.id}`} className="crumb-chip">{q.number} · {q.status === "PENDING" ? "awaiting QC" : `${q.status.toLowerCase()} (${Number(q.acceptedQty)} ok / ${Number(q.rejectedQty)} rejected)`}</Link>
        ))}
      </div>
      {error && <div className="mb-3 text-sm text-red-100 bg-red-500/20 border border-red-300/30 rounded-xl px-3 py-2">{error}</div>}
      {path === "/sales/quotations" && <QuoteSendCard row={row} onChange={() => load().catch((e) => setError(e.message))} />}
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
          <h2 className="font-bold mb-3">{row.allocations ? "Settled invoices" : "Lines"}</h2>
          {(row.lines || []).map((l, i) => (
            <div key={l.id || i} className="text-sm py-2 border-b border-slate-900/8">
            <div className="flex justify-between">
              <span><b className="font-semibold">{l.product?.name || l.hsnSac || "Item"}</b><span className="opacity-70"> · {Number(l.qty)} {l.product?.uom?.code || ""} × {inr(l.rate ?? l.unitCost)}{l.hsnSac ? ` · HSN ${l.hsnSac}` : ""}</span></span>
              <span className="font-semibold">{inr(l.lineTotal ?? Number(l.qty) * Number(l.rate ?? l.unitCost ?? 0))}</span>
            </div>
            {(l.lots?.length > 0 || l.batchNo) && (
              <div className="flex flex-wrap gap-1 mt-1">
                {(l.lots?.length ? l.lots : [{ batchNo: l.batchNo, expiryDate: l.expiryDate }]).map((x, k) => (
                  <Link key={k} to={`/inventory/trace?${x.serialNo ? `serialNo=${encodeURIComponent(x.serialNo)}` : `batchNo=${encodeURIComponent(x.batchNo || "")}`}`} className="lot-chip">
                    {x.serialNo ? `S/N ${x.serialNo}` : x.batchNo ? `Batch ${x.batchNo}` : "Stock"}{x.qty && !x.serialNo ? ` × ${x.qty}` : ""}{x.expiryDate ? ` · exp ${idate(x.expiryDate)}` : ""}
                  </Link>
                ))}
              </div>
            )}
            </div>
          ))}
          {(row.allocations || []).map((a) => (
            <div key={a.id} className="flex justify-between text-sm py-2 border-b border-slate-900/8">
              <span>{a.invoice?.number || "Invoice"}{a.invoice?.date ? ` · ${idate(a.invoice.date)}` : ""}</span>
              <span className="font-semibold">{inr(a.amount)}</span>
            </div>
          ))}
          {row.allocations && row.allocations.length === 0 && <div className="text-sm opacity-70">Kept on account (advance).</div>}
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
