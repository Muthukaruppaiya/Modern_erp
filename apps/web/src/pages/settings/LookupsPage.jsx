import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { ErrorText, Field, PageHeader } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";

export default function LookupsPage() {
  const [lists, setLists] = useState([]);
  const [open, setOpen] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const r = await api("/settings/lookups");
    setLists(r.data || []);
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  async function add(key) {
    if (!draft.trim()) return;
    setError("");
    try {
      await api(`/settings/lookups/${key}/options`, { method: "POST", body: { value: draft.trim(), label: draft.trim() } });
      setDraft("");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function remove(id) {
    setError("");
    try {
      await api(`/settings/lookups/options/${id}`, { method: "DELETE" });
      await load();
    } catch (e) { setError(e.message); }
  }

  return (
    <div>
      <PageHeader
        title="Dropdown lists"
        subtitle="Every choice list in forms is stored per company. Add brands, sources, GST types and more — they appear immediately in create screens."
      />
      <ErrorText error={error} />
      <div className="grid md:grid-cols-2 gap-4">
        {lists.map((list) => (
          <MagneticCard key={list.id} className="p-5">
            <button type="button" className="w-full text-left flex items-center justify-between" onClick={() => setOpen(open === list.key ? "" : list.key)}>
              <div>
                <div className="font-semibold">{list.label}</div>
                <div className="text-xs text-slate-500">{list.key} · {(list.options || []).length} values</div>
              </div>
              <span className="text-slate-400">{open === list.key ? "–" : "+"}</span>
            </button>
            {open === list.key && (
              <div className="mt-4 space-y-2">
                {(list.options || []).map((o) => (
                  <div key={o.id} className="flex items-center justify-between text-sm py-1 border-b border-white/40">
                    <span>{o.label}</span>
                    <button type="button" className="text-xs text-rose-600" onClick={() => remove(o.id)}>Remove</button>
                  </div>
                ))}
                <div className="flex gap-2 pt-2">
                  <Field label="" className="flex-1">
                    <input value={open === list.key ? draft : ""} onChange={(e) => setDraft(e.target.value)} placeholder="New value" />
                  </Field>
                  <button type="button" className="pill pill-dark self-end" onClick={() => add(list.key)}>Add</button>
                </div>
              </div>
            )}
          </MagneticCard>
        ))}
      </div>
    </div>
  );
}
