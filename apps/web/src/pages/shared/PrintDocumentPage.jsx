import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { idate, inr } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { rupeesInWords } from "../hr/PayrollPages.jsx";
import { parseDocNotes } from "../../forms/catalog.js";
import { STATE_NAMES } from "./stateNames.js";

const n = (v) => Number(v || 0);
const qty = (v) => Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const money = (v) => n(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A4 print view for invoices, orders, GRNs, notes and receipts: /print/:kind/:id (?auto=1 opens the print dialog). */
export default function PrintDocumentPage() {
  const { kind, id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [copy, setCopy] = useState("Original for recipient");

  useEffect(() => {
    api(`/print/${kind}/${id}`).then((r) => setData(r.data)).catch((e) => setError(e.message));
  }, [kind, id]);

  useEffect(() => {
    if (!data) return;
    document.title = `${data.doc.number} · ${data.title}`;
    if (params.get("auto") === "1") setTimeout(() => window.print(), 400);
    return () => { document.title = "ERP"; };
  }, [data]);

  if (error) return <div className="print-shell"><div className="print-error">{error}</div></div>;
  if (!data) return <PageLoader label="Preparing document…" />;

  const { company: co, settings: st, doc, warehouse } = data;
  const party = doc.party || {};
  const isPayment = Boolean(doc.allocations);
  const lines = doc.lines || [];
  const hasTax = lines.some((l) => l.taxRate != null);
  const inter = n(doc.igst) > 0;
  const memo = parseDocNotes(doc.notes);
  const accent = st.accent || "#0f2744";
  const isInvoice = ["sales-invoice", "purchase-invoice", "sales-return", "purchase-return"].includes(kind);
  const placeOfSupply = party.stateCode ? `${party.stateCode} – ${STATE_NAMES[party.stateCode] || ""}` : `${co.stateCode} – ${STATE_NAMES[co.stateCode] || ""}`;

  // HSN-wise tax summary (required on GST invoices)
  const hsn = {};
  for (const l of lines) {
    if (l.taxRate == null) continue;
    const k = `${l.hsnSac || l.product?.hsnSac || "—"}|${n(l.taxRate)}`;
    hsn[k] ||= { code: l.hsnSac || l.product?.hsnSac || "—", rate: n(l.taxRate), taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    hsn[k].taxable += n(l.taxable); hsn[k].cgst += n(l.cgst); hsn[k].sgst += n(l.sgst); hsn[k].igst += n(l.igst);
  }
  const total = isPayment ? n(doc.amount) : n(doc.grandTotal) || lines.reduce((s, l) => s + n(l.qty) * n(l.unitCost ?? l.rate), 0);
  const rounded = Math.round(total);

  return (
    <div className="print-shell" style={{ "--accent": accent }}>
      <div className="print-toolbar">
        <button type="button" className="pill" onClick={() => navigate(-1)}>← Back</button>
        <span className="flex-1" />
        {isInvoice && (
          <select value={copy} onChange={(e) => setCopy(e.target.value)} className="!w-auto !py-1.5 text-sm">
            <option>Original for recipient</option>
            <option>Duplicate for transporter</option>
            <option>Triplicate for supplier</option>
            <option value="">(no copy label)</option>
          </select>
        )}
        <button type="button" className="pill pill-dark" onClick={() => window.print()}><Icon name="printer" size={15} /> Print / Save PDF</button>
      </div>

      <article className="a4">
        <header className="a4-head">
          <div className="a4-brand">
            {st.logo && <img src={st.logo} alt="" className="a4-logo" />}
            <div>
              <h1>{co.tradeName || co.legalName}</h1>
              {co.tradeName && <div className="a4-sub">{co.legalName}</div>}
              <div className="a4-sub">{[co.address, co.city, co.pincode].filter(Boolean).join(", ")}</div>
              <div className="a4-sub">{[co.phone && `Ph ${co.phone}`, co.email].filter(Boolean).join(" · ")}</div>
              <div className="a4-sub"><b>{co.gstin ? `GSTIN ${co.gstin}` : ""}</b>{co.pan ? ` · PAN ${co.pan}` : ""}{` · State ${co.stateCode} ${STATE_NAMES[co.stateCode] || ""}`}</div>
            </div>
          </div>
          <div className="a4-title">
            <div className="a4-doc">{data.title}</div>
            {isInvoice && copy && <div className="a4-copy">{copy}</div>}
            {doc.status !== "CONFIRMED" && <div className="a4-stamp">{doc.status}</div>}
          </div>
        </header>

        <section className="a4-meta">
          <div className="a4-party">
            <div className="a4-label">{data.partyLabel}</div>
            <div className="a4-name">{party.name}</div>
            <div>{[party.address, party.city, party.pincode].filter(Boolean).join(", ")}</div>
            {party.phone && <div>Ph {party.phone}</div>}
            {party.gstin ? <div><b>GSTIN {party.gstin}</b></div> : <div className="a4-muted">Unregistered</div>}
            {party.stateCode && <div>State {party.stateCode} {STATE_NAMES[party.stateCode] || ""}</div>}
          </div>
          <table className="a4-kv">
            <tbody>
              <tr><th>Number</th><td><b>{doc.number}</b></td></tr>
              <tr><th>Date</th><td>{idate(doc.date)}</td></tr>
              {!isPayment && <tr><th>Place of supply</th><td>{placeOfSupply}</td></tr>}
              {isPayment && <tr><th>Mode</th><td>{doc.method}{doc.account ? ` · ${doc.account.name}` : ""}</td></tr>}
              {doc.reference && <tr><th>Reference</th><td>{doc.reference}</td></tr>}
              {warehouse && <tr><th>Warehouse</th><td>{warehouse.name}</td></tr>}
              {doc.validUntil && <tr><th>Valid until</th><td>{idate(doc.validUntil)}</td></tr>}
              {party.paymentTermsDays > 0 && kind === "sales-invoice" && <tr><th>Due date</th><td>{idate(new Date(new Date(doc.date).getTime() + party.paymentTermsDays * 86400000))}</td></tr>}
              {doc.approvalStatus === "APPROVED" && <tr><th>Approval</th><td>Approved {doc.approvedAt ? idate(doc.approvedAt) : ""}</td></tr>}
            </tbody>
          </table>
        </section>

        {!isPayment && (
          <table className="a4-lines">
            <thead>
              <tr>
                <th>#</th><th className="l">Item</th><th>HSN/SAC</th><th>Qty</th><th>Rate</th>
                {hasTax && <><th>Taxable</th><th>GST</th></>}
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const rate = n(l.rate ?? l.unitCost);
                const amount = hasTax ? n(l.lineTotal) : n(l.qty) * rate;
                return (
                  <tr key={l.id}>
                    <td>{i + 1}</td>
                    <td className="l"><b>{l.product?.name || "Item"}</b>{l.product?.sku && <div className="a4-muted">{l.product.sku}</div>}
                      {l.lots?.length > 0 && (
                        <div className="a4-muted">
                          {l.lots.some((x) => x.serialNo)
                            ? `S/N: ${l.lots.map((x) => x.serialNo).filter(Boolean).join(", ")}`
                            : l.lots.map((x) => [x.batchNo && `Batch ${x.batchNo}`, x.mfgDate && `Mfg ${idate(x.mfgDate)}`, x.expiryDate && `Exp ${idate(x.expiryDate)}`, l.lots.length > 1 && `× ${x.qty}`].filter(Boolean).join(" · ")).filter(Boolean).join(" | ")}
                        </div>
                      )}
                    </td>
                    <td>{l.hsnSac || l.product?.hsnSac || "—"}</td>
                    <td>{qty(l.qty)} {l.product?.uom?.code || ""}</td>
                    <td>{money(rate)}</td>
                    {hasTax && <><td>{money(l.taxable)}</td><td>{n(l.taxRate)}%<div className="a4-muted">{money(n(l.cgst) + n(l.sgst) + n(l.igst))}</div></td></>}
                    <td><b>{money(amount)}</b></td>
                  </tr>
                );
              })}
              {Array.from({ length: Math.max(0, 6 - lines.length) }).map((_, i) => <tr key={`f${i}`} className="a4-filler"><td colSpan={hasTax ? 8 : 6}>&nbsp;</td></tr>)}
            </tbody>
          </table>
        )}

        {isPayment && (
          <div className="a4-receipt">
            <p>{kind === "receipt" ? "Received with thanks from" : "Paid to"} <b>{party.name}</b> the sum of <b>{inr(doc.amount)}</b> ({rupeesInWords(n(doc.amount))}) by <b>{doc.method}</b>{doc.reference ? ` (ref ${doc.reference})` : ""}.</p>
            {doc.allocations.length > 0 ? (
              <table className="a4-lines">
                <thead><tr><th className="l">Against invoice</th><th>Date</th><th>Invoice total</th><th>Adjusted</th></tr></thead>
                <tbody>{doc.allocations.map((a) => <tr key={a.id}><td className="l">{a.invoice?.number}</td><td>{idate(a.invoice?.date)}</td><td>{money(a.invoice?.grandTotal)}</td><td><b>{money(a.amount)}</b></td></tr>)}</tbody>
              </table>
            ) : <p className="a4-muted">Kept on account as an advance.</p>}
          </div>
        )}

        <section className="a4-bottom">
          <div className="a4-left">
            <div className="a4-label">Amount in words</div>
            <div className="a4-words">{rupeesInWords(hasTax ? rounded : total)}</div>
            {Object.keys(hsn).length > 0 && (
              <table className="a4-hsn">
                <thead><tr><th>HSN/SAC</th><th>Rate</th><th>Taxable</th>{inter ? <th>IGST</th> : <><th>CGST</th><th>SGST</th></>}</tr></thead>
                <tbody>{Object.values(hsn).map((h) => <tr key={`${h.code}${h.rate}`}><td>{h.code}</td><td>{h.rate}%</td><td>{money(h.taxable)}</td>{inter ? <td>{money(h.igst)}</td> : <><td>{money(h.cgst)}</td><td>{money(h.sgst)}</td></>}</tr>)}</tbody>
              </table>
            )}
            {(st.bankName || st.bankAccount || st.upiId) && ["sales-invoice", "quotation", "sales-order"].includes(kind) && (
              <div className="a4-bank">
                <div className="a4-label">Bank details</div>
                {st.bankName && <div>{st.bankName}{st.bankBranch ? `, ${st.bankBranch}` : ""}</div>}
                {st.bankAccount && <div>A/c <b>{st.bankAccount}</b>{st.bankIfsc ? ` · IFSC ${st.bankIfsc}` : ""}</div>}
                {st.upiId && <div>UPI {st.upiId}</div>}
              </div>
            )}
            {memo.memo && <div className="a4-note"><span className="a4-label">Notes</span> {memo.memo}</div>}
          </div>
          {!isPayment && (
            <table className="a4-totals">
              <tbody>
                {hasTax && <tr><th>Taxable value</th><td>{money(doc.subtotal)}</td></tr>}
                {n(doc.cgst) > 0 && <tr><th>CGST</th><td>{money(doc.cgst)}</td></tr>}
                {n(doc.sgst) > 0 && <tr><th>SGST</th><td>{money(doc.sgst)}</td></tr>}
                {n(doc.igst) > 0 && <tr><th>IGST</th><td>{money(doc.igst)}</td></tr>}
                {n(doc.tcsAmount) > 0 && <tr><th>TCS @ {n(doc.tcsRate)}%</th><td>{money(doc.tcsAmount)}</td></tr>}
                {hasTax && Math.abs(rounded - total) >= 0.005 && <tr><th>Round off</th><td>{money(rounded - total)}</td></tr>}
                <tr className="a4-grand"><th>Total</th><td>₹ {money(hasTax ? rounded : total)}</td></tr>
                {n(doc.tdsAmount) > 0 && <tr><th>Less TDS @ {n(doc.tdsRate)}%</th><td>−{money(doc.tdsAmount)}</td></tr>}
                {doc.paidAmount != null && n(doc.paidAmount) > 0 && <>{n(doc.paidAmount) - n(doc.tdsAmount) > 0.005 && <tr><th>Paid</th><td>{money(n(doc.paidAmount) - n(doc.tdsAmount))}</td></tr>}<tr><th>Balance due</th><td><b>{money(n(doc.grandTotal) - n(doc.paidAmount))}</b></td></tr></>}
              </tbody>
            </table>
          )}
        </section>

        <footer className="a4-foot">
          <div className="a4-terms">
            {st.terms && ["sales-invoice", "quotation", "sales-order", "purchase-order"].includes(kind) && (
              <><div className="a4-label">Terms &amp; conditions</div><div className="whitespace-pre-line">{st.terms}</div></>
            )}
            {kind === "grn" && <div className="a4-sign-row"><span>Received by</span><span>Checked by (QC)</span><span>Store in-charge</span></div>}
          </div>
          <div className="a4-sign">
            <div>For <b>{co.tradeName || co.legalName}</b></div>
            <div className="a4-sign-space" />
            <div>{st.signatory || "Authorised Signatory"}</div>
          </div>
        </footer>
        {st.footer && <div className="a4-footer-note">{st.footer}</div>}
      </article>
    </div>
  );
}
