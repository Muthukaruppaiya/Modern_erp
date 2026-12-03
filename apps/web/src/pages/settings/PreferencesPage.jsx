import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, Card, Field, PageHeader } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";
import { toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { serialSupported } from "../../services/weighbridge.js";
import { PrLevelsEditor } from "../purchase/SourcingPages.jsx";

const BAUDS = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

/** Company preferences: print layout, PO approval limit, weighbridge serial settings. */
export default function PreferencesPage() {
  const { has } = useAuth();
  const canEdit = has("company.manage");
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { api("/company/settings").then((r) => setS(r.data)).catch((e) => toast.error(e.message)); }, []);
  if (!s) return <PageLoader label="Loading preferences…" />;

  const set = (group, key) => (e) => setS({ ...s, [group]: { ...s[group], [key]: e?.target ? e.target.value : e } });

  function pickLogo(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) return toast.error("Use a PNG, JPEG, WEBP or SVG image");
    if (file.size > 280_000) return toast.error("Logo must be under 280 KB — resize it first");
    const r = new FileReader();
    r.onload = () => setS((cur) => ({ ...cur, print: { ...cur.print, logo: r.result } }));
    r.readAsDataURL(file);
  }

  async function save() {
    setSaving(true);
    try {
      const body = {
        print: s.print,
        approval: { poLimit: Number(s.approval.poLimit || 0), prLevels: s.approval.prLevels },
        inventory: { valuation: s.inventory.valuation, expiryWarnDays: Number(s.inventory.expiryWarnDays || 30) },
        weighbridge: { baudRate: Number(s.weighbridge.baudRate), pattern: s.weighbridge.pattern || "" },
      };
      const r = await api("/company/settings", { method: "PUT", body, silent: true });
      setS(r.data);
      toast.success("Preferences saved");
    } catch (e) { toast.error(e.message); } finally { setSaving(false); }
  }

  return (
    <div>
      <PageHeader
        title="Print, approvals, stock & weighbridge"
        subtitle="How your documents look, which purchase orders need a manager's approval, and how the weighbridge indicator is read."
        actions={canEdit && <Button disabled={saving} onClick={save}>{saving ? "Saving…" : "Save preferences"}</Button>}
      />
      {!canEdit && <div className="crumb-chip mb-4">View only — you need the “company.manage” permission to change these.</div>}
      <fieldset disabled={!canEdit} className="grid xl:grid-cols-2 gap-4">
        <Card>
          <h2 className="font-bold mb-3">Printed documents</h2>
          <div className="flex items-center gap-4 mb-4">
            <div className="logo-box">{s.print.logo ? <img src={s.print.logo} alt="Logo" /> : <span>No logo</span>}</div>
            <div className="flex flex-col gap-2">
              <label className="pill cursor-pointer !normal-case !tracking-normal !text-sm !mb-0">
                Upload logo<input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => pickLogo(e.target.files[0])} />
              </label>
              {s.print.logo && <button type="button" className="text-xs text-red-700 text-left" onClick={() => set("print", "logo")("")}>Remove logo</button>}
            </div>
            <Field label="Accent colour" className="ml-auto">
              <input type="color" className="!w-16 !h-10 !p-1" value={s.print.accent} onChange={set("print", "accent")} />
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Bank name"><input value={s.print.bankName} onChange={set("print", "bankName")} placeholder="HDFC Bank" /></Field>
            <Field label="Branch"><input value={s.print.bankBranch} onChange={set("print", "bankBranch")} /></Field>
            <Field label="Account number"><input value={s.print.bankAccount} onChange={set("print", "bankAccount")} /></Field>
            <Field label="IFSC"><input value={s.print.bankIfsc} onChange={(e) => set("print", "bankIfsc")(e.target.value.toUpperCase())} /></Field>
            <Field label="UPI ID"><input value={s.print.upiId} onChange={set("print", "upiId")} placeholder="business@okhdfc" /></Field>
            <Field label="Signatory line"><input value={s.print.signatory} onChange={set("print", "signatory")} /></Field>
          </div>
          <Field label="Terms & conditions (invoices, quotations, orders)" className="mt-3">
            <textarea rows={4} value={s.print.terms} onChange={set("print", "terms")} />
          </Field>
          <Field label="Footer note" className="mt-3"><input value={s.print.footer} onChange={set("print", "footer")} /></Field>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <h2 className="font-bold mb-1">Purchase order approval</h2>
            <p className="text-sm text-[var(--card-muted)] mb-3">
              Purchase orders above this amount must be approved by someone with the “purchase.approve” permission (Admin and Manager roles) before they can be confirmed. Set 0 to turn approval off.
            </p>
            <Field label="Approval needed above (₹)">
              <input type="number" min="0" step="1000" value={s.approval.poLimit} onChange={set("approval", "poLimit")} />
            </Field>
          </Card>

          <Card>
            <h2 className="font-bold mb-1">Purchase request approvals</h2>
            <p className="text-sm text-[var(--card-muted)] mb-3">Each request goes through the levels whose amount it reaches, in order.</p>
            <PrLevelsEditor value={s.approval.prLevels} disabled={!canEdit} onChange={(v) => setS({ ...s, approval: { ...s.approval, prLevels: v } })} />
          </Card>

          <Card>
            <h2 className="font-bold mb-1">Stock valuation & expiry</h2>
            <p className="text-sm text-[var(--card-muted)] mb-3">How issued stock is costed (cost of goods sold, closing stock, production cost). A change applies to movements from now on.</p>
            <div className="form-grid">
              <Field label="Valuation method">
                <select value={s.inventory.valuation} onChange={set("inventory", "valuation")}>
                  <option value="FIFO">FIFO — first in, first out</option>
                  <option value="AVERAGE">Weighted average cost</option>
                </select>
              </Field>
              <Field label="Flag batches expiring within (days)">
                <input type="number" min="1" max="365" value={s.inventory.expiryWarnDays} onChange={set("inventory", "expiryWarnDays")} />
              </Field>
            </div>
          </Card>

          <Card>
            <h2 className="font-bold mb-1">Weighbridge indicator</h2>
            <p className="text-sm text-[var(--card-muted)] mb-3">
              Connect the indicator's RS-232 / USB-serial cable to the weighbridge PC, then use “Read from scale” on the weighment screens (Chrome or Edge).
              {!serialSupported() && <b className="block text-amber-700 mt-1">This browser cannot open serial ports — use Chrome or Edge on the weighbridge PC.</b>}
            </p>
            <div className="form-grid">
              <Field label="Baud rate">
                <select value={s.weighbridge.baudRate} onChange={set("weighbridge", "baudRate")}>{BAUDS.map((b) => <option key={b} value={b}>{b}</option>)}</select>
              </Field>
              <Field label="Custom pattern (optional)">
                <input value={s.weighbridge.pattern} onChange={set("weighbridge", "pattern")} placeholder="e.g. ST,GS,\s*([\d.]+)kg" />
              </Field>
            </div>
            <p className="text-xs text-[var(--card-muted)] mt-2">Leave the pattern blank to pick the last number on each line the indicator sends (works for most Indian indicators: Essae, Avery, Leo, Mettler). If the indicator sends something unusual, enter a pattern whose first bracket captures the weight.</p>
          </Card>
        </div>
      </fieldset>
    </div>
  );
}
