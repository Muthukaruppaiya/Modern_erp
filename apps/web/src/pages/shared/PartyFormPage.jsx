import { useState } from "react";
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
    </FormWorkspace>
  );
}
