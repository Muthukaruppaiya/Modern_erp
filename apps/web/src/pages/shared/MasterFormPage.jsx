import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Field } from "../../components/ui.jsx";
import { FormWorkspace, SectionCard } from "../../forms/FormLayout.jsx";

export default function MasterFormPage({ title, path, listPath, fields }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    const body = { ...form };
    fields.forEach((f) => { if (f.type === "number") body[f.key] = Number(body[f.key] || 0); });
    try {
      await api(path, { method: "POST", body });
      navigate(listPath);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormWorkspace title={`New ${title}`} subtitle="Create on a full page." backTo={listPath} onSubmit={submit} saving={saving} error={error}>
      <SectionCard title="Details">
        {fields.map((f) => (
          <Field key={f.key} label={f.label}>
            <input
              type={f.type || "text"}
              required={f.required !== false}
              value={form[f.key] || ""}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
            />
          </Field>
        ))}
      </SectionCard>
    </FormWorkspace>
  );
}
