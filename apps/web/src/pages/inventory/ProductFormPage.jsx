import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { FormWorkspace, SectionCard, renderField } from "../../forms/FormLayout.jsx";
import { PRODUCT_CORE, PRODUCT_SECTIONS, flattenSections, splitCoreExtra } from "../../forms/catalog.js";
import { useBundle } from "../../hooks/useBundle.js";

export default function ProductFormPage() {
  const navigate = useNavigate();
  const { bundle, error: bundleError } = useBundle();
  const lookups = bundle;
  const [form, setForm] = useState(() => flattenSections(PRODUCT_SECTIONS, { type: "GOODS", isActive: "true" }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!bundle.uoms?.length) return;
    setForm((f) => ({
      ...f,
      uomId: f.uomId || bundle.uoms[0]?.id || "",
      taxRateId: f.taxRateId || bundle.taxes.find((x) => Number(x.rate) === 18)?.id || bundle.taxes[0]?.id || "",
      categoryId: f.categoryId || bundle.cats[0]?.id || "",
      defaultWarehouse: f.defaultWarehouse || bundle.warehouses.find((w) => w.isDefault)?.id || bundle.warehouses[0]?.id || "",
    }));
  }, [bundle]);

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const { core, extra } = splitCoreExtra(form, PRODUCT_CORE);
    try {
      await api("/inventory/products", {
        method: "POST",
        body: {
          ...core,
          purchasePrice: Number(core.purchasePrice || 0),
          salePrice: Number(core.salePrice || 0),
          reorderLevel: Number(core.reorderLevel || 0),
          isActive: String(core.isActive) !== "false",
          categoryId: core.categoryId || null,
          extra,
        },
      });
      navigate("/inventory/products");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormWorkspace
      title="New product"
      subtitle="Leave SKU blank to auto-generate from Settings prefixes. GST, pricing and stock live on this page."
      backTo="/inventory/products"
      onSubmit={submit}
      saving={saving}
      error={error || bundleError}
    >
      {PRODUCT_SECTIONS.map((s) => (
        <SectionCard key={s.title} title={s.title}>
          {s.fields.map((f) => renderField(f, form, setForm, lookups))}
        </SectionCard>
      ))}
    </FormWorkspace>
  );
}
