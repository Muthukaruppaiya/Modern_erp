import { useEffect, useState } from "react";
import { PAN_HOLDER_TYPES, gstinProblem, isValidGstin, isValidPan } from "@erp/shared";
import { STATE_NAMES } from "./stateNames.js";
import { useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { FormWorkspace, SectionCard, renderField } from "../../forms/FormLayout.jsx";
import { PARTY_CORE, PARTY_SECTIONS, flattenSections, splitCoreExtra } from "../../forms/catalog.js";
import { useBundle } from "../../hooks/useBundle.js";

export default function PartyFormPage({ kind }) {
  const isSupplier = kind === "supplier";
  const navigate = useNavigate();
  const list = isSupplier ? "/purchase/suppliers" : "/sales/customers";
  const { bundle, error: bundleError } = useBundle();
  const [form, setForm] = useState(() => flattenSections(PARTY_SECTIONS, { stateCode: "33", paymentTermsDays: 0 }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // GSTIN drives state code and PAN (Indian standard: chars 1–2 = state, 3–12 = PAN).
  const g = String(form.gstin || "").trim().toUpperCase();
  useEffect(() => {
    if (isValidGstin(g)) setForm((f) => ({ ...f, gstin: g, stateCode: g.slice(0, 2), pan: g.slice(2, 12) }));
  }, [g]);
  const gProblem = g ? gstinProblem(g) : null;
  const pan = String(form.pan || "").toUpperCase();

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const { core, extra } = splitCoreExtra(form, PARTY_CORE);
    try {
      await api("/parties", {
        method: "POST",
        body: {
          ...core,
          paymentTermsDays: Number(core.paymentTermsDays || 0),
          isSupplier,
          isCustomer: !isSupplier,
          ...(isSupplier && form.tdsSectionId ? { tdsSectionId: form.tdsSectionId } : {}),
          extra,
        },
      });
      navigate(list);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormWorkspace
      title={isSupplier ? "New supplier" : "New customer"}
      subtitle="Leave party number blank to auto-generate CUS or SUP from Settings."
      backTo={list}
      onSubmit={submit}
      saving={saving}
      error={error || bundleError}
    >
      {PARTY_SECTIONS.map((s) => (
        <SectionCard key={s.title} title={s.title}>
          {s.fields.map((f) => renderField(f, form, setForm, bundle))}
        </SectionCard>
      ))}
      <SectionCard title="GST check">
        <div className="span-all text-sm">
          {!g && <span className="text-[var(--card-muted)]">No GSTIN — the party is treated as unregistered (B2C). Enter the 15-character GSTIN to fill state and PAN automatically.</span>}
          {g && gProblem && <span className="text-red-700 font-semibold">✕ {gProblem}</span>}
          {g && !gProblem && (
            <span className="text-emerald-700 font-semibold">
              ✓ Valid GSTIN · State {g.slice(0, 2)} {STATE_NAMES[g.slice(0, 2)] || ""} · PAN {g.slice(2, 12)} ({PAN_HOLDER_TYPES[g[5]] || "—"})
            </span>
          )}
          {!g && pan && !isValidPan(pan) && <div className="text-red-700 mt-1">PAN must look like ABCDE1234F.</div>}
        </div>
      </SectionCard>
      {isSupplier && (
        <SectionCard title="TDS">
          {renderField({ key: "tdsSectionId", label: "Deduct TDS on bills under", type: "select", placeholder: "No TDS", options: (bundle.tdsSections || []).map((t) => ({ value: t.id, label: `${t.code} — ${t.name}` })) }, form, setForm, bundle)}
        </SectionCard>
      )}
    </FormWorkspace>
  );
}
