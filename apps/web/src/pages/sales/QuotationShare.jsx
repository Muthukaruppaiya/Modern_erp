import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Button, Status, idate, inr } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";
import { confirmDialog, toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { rupeesInWords } from "../hr/PayrollPages.jsx";

const RESPONSE = { ACCEPTED: "ACCEPTED", CHANGES: "CHANGES ASKED", DECLINED: "DECLINED" };
const quoteLink = (token) => `${window.location.origin}/q/${token}`;
/** wa.me needs the number with country code and no symbols. */
const waNumber = (phone) => {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith("0")) return `91${d.slice(1)}`;
  return d;
};

/** "Send to customer" panel on a quotation: share by WhatsApp / email / link, see the reply, convert to a sales order. */
export function QuoteSendCard({ row, onChange }) {
  const { has, company } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const canSend = has("sales.manage") && row.status !== "CANCELLED";
  const order = (row.orders || []).find((o) => o.status !== "CANCELLED");
  const from = company?.tradeName || company?.legalName || "us";

  async function share() {
    if (row.status === "DRAFT" && !(await confirmDialog({ title: "Send this quotation?", message: "Sending finalises it — to change prices later, make a new quotation.", confirmText: "Finalise & send" }))) return null;
    setBusy(true);
    try {
      const r = await api(`/sales/quotations/${row.id}/share`, { method: "POST", silent: true });
      onChange();
      return r.data.token;
    } catch (e) { toast.error(e.message); return null; } finally { setBusy(false); }
  }
  const message = (token) => `Dear ${row.party?.name},\n\nPlease find our quotation ${row.number} for ${inr(row.grandTotal)}${row.validUntil ? `, valid till ${idate(row.validUntil)}` : ""}:\n${quoteLink(token)}\n\nYou can accept it or ask for changes on the same page.\n\nRegards,\n${from}`;

  async function viaWhatsApp() {
    // Open the window first (browsers block pop-ups opened after an await), then point it at WhatsApp.
    const w = window.open("", "_blank");
    const token = row.shareToken || (await share());
    if (!token) { w?.close(); return; }
    const url = `https://wa.me/${waNumber(row.party?.phone)}?text=${encodeURIComponent(message(token))}`;
    if (w) w.location.href = url; else window.location.href = url;
  }
  async function viaEmail() {
    const token = row.shareToken || (await share());
    if (!token) return;
    window.location.href = `mailto:${row.party?.email || ""}?subject=${encodeURIComponent(`Quotation ${row.number} from ${from}`)}&body=${encodeURIComponent(message(token))}`;
  }
  async function copyLink() {
    const token = row.shareToken || (await share());
    if (!token) return;
    await navigator.clipboard?.writeText(quoteLink(token));
    toast.success("Customer link copied");
  }
  async function convert() {
    if (!(await confirmDialog({ title: "Create sales order?", message: `A draft sales order is made from ${row.number} with the same items and rates.`, confirmText: "Create sales order" }))) return;
    try {
      const r = await api(`/sales/quotations/${row.id}/convert`, { method: "POST", body: {}, silent: true });
      toast.success(`Sales order ${r.data.number} created`);
      navigate(`/sales/orders/${r.data.id}`);
    } catch (e) { toast.error(e.message); }
  }

  return (
    <MagneticCard className="p-5 mb-4">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex-1 min-w-[260px]">
          <h2 className="font-bold mb-2">Send to customer</h2>
          <div className="quote-track">
            <span className={row.sentAt ? "is-done" : ""}><b>{row.sentAt ? "✓" : 1}</b>Sent{row.sentAt ? ` ${idate(row.sentAt)}` : ""}</span>
            <span className={row.viewedAt ? "is-done" : ""}><b>{row.viewedAt ? "✓" : 2}</b>Opened{row.viewedAt ? ` ${idate(row.viewedAt)}` : ""}</span>
            <span className={row.response === "ACCEPTED" ? "is-done" : row.response ? "is-warn" : ""}><b>{row.response === "ACCEPTED" ? "✓" : 3}</b>{row.response ? RESPONSE[row.response].toLowerCase() : "Customer reply"}</span>
            <span className={order ? "is-done" : ""}><b>{order ? "✓" : 4}</b>Sales order</span>
          </div>
          {row.response && (
            <div className={`quote-reply ${row.response === "ACCEPTED" ? "is-ok" : "is-warn"}`}>
              <Status value={RESPONSE[row.response]} /> by <b>{row.responseBy}</b> on {idate(row.respondedAt)}
              {row.responseNote && <div className="mt-1">“{row.responseNote}”</div>}
            </div>
          )}
          {row.validUntil && <div className="text-xs text-[var(--card-muted)] mt-2">Valid until {idate(row.validUntil)}{new Date(row.validUntil) < new Date(new Date().toISOString().slice(0, 10)) ? " — expired" : ""}</div>}
          {!row.party?.phone && !row.party?.email && <div className="text-xs text-amber-700 mt-2">No phone or email on this customer — add them on the customer page, or copy the link.</div>}
        </div>
        <div className="flex flex-wrap gap-2 items-start">
          {canSend && <Button disabled={busy} onClick={viaWhatsApp}>WhatsApp</Button>}
          {canSend && <Button variant="glass" disabled={busy} onClick={viaEmail}>Email</Button>}
          {canSend && <Button variant="glass" disabled={busy} onClick={copyLink}>Copy link</Button>}
          <Link className="pill" to={`/print/quotation/${row.id}`}>Print / PDF</Link>
          {order
            ? <Link className="pill pill-dark" to={`/sales/orders/${order.id}`}>Open {order.number}</Link>
            : has("sales.manage") && row.status !== "CANCELLED" && row.response !== "DECLINED" && <Button variant={row.response === "ACCEPTED" ? "primary" : "glass"} onClick={convert}>Convert to sales order</Button>}
        </div>
      </div>
    </MagneticCard>
  );
}

/** Page the customer opens from the link (no login): view, print, accept / ask for changes / decline. */
export function CustomerQuotePage() {
  const { token } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => fetch(`/api/v1/public/quotation/${token}`).then((r) => r.json().then((j) => ({ ok: r.ok, j }))).then(({ ok, j }) => {
    if (!ok) throw new Error(j.error?.message || "Link not valid");
    setD(j.data);
  }).catch((e) => setError(e.message));
  useEffect(() => { document.getElementById("boot-loader")?.remove(); load(); }, [token]);

  async function respond(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/v1/public/quotation/${token}/respond`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: mode, name, note: note || undefined }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error?.message || "Could not send");
      setMode(null);
      await load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  if (!d) return <div className="quote-shell"><div className="quote-card">{error ? <><h1 className="text-lg font-bold">Link not available</h1><p>{error}</p></> : "Loading…"}</div></div>;
  const q = d.quotation;
  const n = (v) => Number(v || 0);
  const inter = n(q.igst) > 0;
  const closed = q.cancelled || ["ACCEPTED", "DECLINED"].includes(q.response);
  return (
    <div className="quote-shell" style={{ "--accent": d.print.accent || "#0f2744" }}>
      <div className="quote-card cq">
        <div className="quote-head">
          <div className="flex items-center gap-3">
            {d.print.logo && <img src={d.print.logo} alt="" className="cq-logo" />}
            <div><div className="quote-co">{d.company.name}</div><div className="quote-sub">{[d.company.address, d.company.gstin && `GSTIN ${d.company.gstin}`].filter(Boolean).join(" · ")}</div><div className="quote-sub">{[d.company.phone, d.company.email].filter(Boolean).join(" · ")}</div></div>
          </div>
          <div className="text-right"><div className="quote-doc">Quotation</div><div className="quote-sub">{q.number} · {idate(q.date)}</div>{q.validUntil && <div className={`quote-sub ${q.expired ? "text-red-700 font-bold" : ""}`}>Valid until {idate(q.validUntil)}{q.expired ? " (expired)" : ""}</div>}</div>
        </div>
        <p className="mb-3">To <b>{d.customer.name}</b>{d.customer.gstin ? ` · GSTIN ${d.customer.gstin}` : ""}{d.customer.address ? <span className="quote-sub block">{d.customer.address}</span> : null}</p>
        <div className="overflow-auto">
          <table className="quote-table">
            <thead><tr><th>#</th><th>Item</th><th>HSN</th><th>Qty</th><th>Rate ₹</th><th>GST</th><th>Amount ₹</th></tr></thead>
            <tbody>
              {d.lines.map((l, i) => (
                <tr key={l.id}><td>{i + 1}</td><td><b>{l.product}</b></td><td>{l.hsnSac || "—"}</td><td>{n(l.qty)} {l.uom}</td><td>{n(l.rate).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td><td>{n(l.taxRate)}%</td><td><b>{n(l.lineTotal).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</b></td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="cq-totals">
          <div>Taxable value <b>{inr(q.subtotal)}</b></div>
          {inter ? <div>IGST <b>{inr(q.igst)}</b></div> : <><div>CGST <b>{inr(q.cgst)}</b></div><div>SGST <b>{inr(q.sgst)}</b></div></>}
          <div className="cq-grand">Total <b>{inr(q.grandTotal)}</b></div>
          <div className="quote-sub">{rupeesInWords(n(q.grandTotal))}</div>
        </div>
        {q.notes && <div className="quote-terms"><b>Note</b><div>{q.notes}</div></div>}
        {d.print.terms && <div className="quote-terms"><b>Terms & conditions</b><div className="whitespace-pre-line">{d.print.terms}</div></div>}

        {q.response && (
          <div className={`quote-done ${q.response === "ACCEPTED" ? "" : "cq-warn"}`}>
            {q.response === "ACCEPTED" ? "✓ Accepted" : q.response === "DECLINED" ? "Declined" : "Changes requested"} by <b>{q.responseBy}</b> on {idate(q.respondedAt)}{q.responseNote ? ` — “${q.responseNote}”` : ""}
            {q.response === "ACCEPTED" && <div>Thank you! We will confirm the order and delivery shortly.</div>}
            {q.response === "CHANGES" && <div>We will send you a revised quotation. You can still accept this one below.</div>}
          </div>
        )}
        {q.cancelled && <div className="quote-done cq-warn">This quotation has been withdrawn.</div>}
        {error && <div className="text-red-700 mt-3">{error}</div>}

        {!closed && !mode && (
          <div className="cq-actions">
            <button type="button" className="cq-accept" disabled={q.expired} onClick={() => setMode("ACCEPTED")}>Accept quotation</button>
            <button type="button" onClick={() => setMode("CHANGES")}>Ask for changes</button>
            <button type="button" onClick={() => setMode("DECLINED")}>Decline</button>
            <button type="button" onClick={() => window.print()}>Print / Save PDF</button>
          </div>
        )}
        {mode && (
          <form className="cq-form" onSubmit={respond}>
            <b>{mode === "ACCEPTED" ? "Accept this quotation" : mode === "CHANGES" ? "What should we change?" : "Decline this quotation"}</b>
            <label>Your name<input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name and designation" /></label>
            <label>{mode === "ACCEPTED" ? "Comment (optional)" : mode === "CHANGES" ? "Changes needed" : "Reason"}<textarea rows={3} required={mode !== "ACCEPTED"} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <div className="cq-actions"><button type="submit" className="cq-accept" disabled={busy}>{busy ? "Sending…" : "Send"}</button><button type="button" onClick={() => setMode(null)}>Back</button></div>
          </form>
        )}
        <div className="mt-6 text-right text-sm">For <b>{d.company.legalName}</b><div className="quote-sub">{d.print.signatory || "Authorised Signatory"}</div></div>
      </div>
      <div className="quote-powered">Sent via Gypsy ERP</div>
    </div>
  );
}
