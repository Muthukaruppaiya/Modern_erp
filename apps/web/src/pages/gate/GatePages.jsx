import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { GATE_FLOW_PURPOSES, GATE_PURPOSES, localToday } from "@erp/shared";
import { api } from "../../services/api/client.js";
import { promptDialog } from "../../components/Feedback.jsx";
import { Button, Card, ErrorText, Field, PageHeader, Status, Table, Toolbar, idate } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { FormWorkspace, SectionCard } from "../../forms/FormLayout.jsx";
import { useBundle } from "../../hooks/useBundle.js";
import { StagePill, WorkflowSteps } from "./GateWorkflowPages.jsx";
import { PageLoader } from "../../components/Loading.jsx";

// ------------------------------------------------------------------ helpers

const REF_LABEL = {
  PURCHASE_ORDER: "Purchase order", GRN: "GRN", PURCHASE_INVOICE: "Purchase invoice", PURCHASE_RETURN: "Purchase return",
  SALES_ORDER: "Sales order", SALES_INVOICE: "Sales invoice", SALES_RETURN: "Sales return",
};
const REF_PATH = {
  PURCHASE_ORDER: "/purchase/orders", GRN: "/purchase/grns", PURCHASE_INVOICE: "/purchase/invoices", PURCHASE_RETURN: "/purchase/returns",
  SALES_ORDER: "/sales/orders", SALES_INVOICE: "/sales/invoices", SALES_RETURN: "/sales/returns",
};
const PEOPLE_PURPOSES = ["VISITOR", "EMPLOYEE", "SERVICE"];
const NO_MATERIAL = ["VISITOR", "EMPLOYEE"];

const purposeLabel = (p) => GATE_PURPOSES[p]?.label || p;

/** Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">. */
function nowLocal(d = new Date()) {
  return `${localToday(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function dt(v) {
  if (!v) return "—";
  const d = new Date(v);
  return `${idate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function duration(hours) {
  if (hours == null) return "—";
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
const kg = (v) => (v == null || v === "" ? "—" : `${Number(v).toLocaleString("en-IN")} kg`);
const who = (e) => e.visitorName || e.driverName || "—";

function GateStatus({ entry }) {
  if (entry.overstay) return <span className="status-pill bg-red-500/12 text-red-700"><i />OVERSTAY</span>;
  return <Status value={entry.status} />;
}

function Stat({ label, value, tone }) {
  return (
    <div className={`stat-card ${tone} glass-card p-5`}>
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-[26px] font-bold tracking-tight mt-2 text-slate-900">{value}</div>
    </div>
  );
}

// ------------------------------------------------------------------ Gate home

export function GateHomePage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api("/gate/summary").then((r) => setData(r.data)).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);
  return (
    <div>
      <PageHeader
        title="Gate"
        subtitle="Security desk: log every vehicle and visitor coming in, and mark them out when they leave."
        actions={<>
          <Link to="/gate/in" className="pill pill-dark"><Icon name="plus" size={16} /> Gate in</Link>
          <Link to="/gate/entries" className="pill">Gate register</Link>
        </>}
      />
      <ErrorText error={error} />
      {data && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6 stagger">
          <Stat label="Inside now" value={data.insideCount} tone="stat-1" />
          <Stat label={`Overstay (> ${data.overstayHours}h)`} value={data.overstayCount} tone="stat-4" />
          <Stat label="In today" value={data.inToday} tone="stat-2" />
          <Stat label="Out today" value={data.outToday} tone="stat-3" />
          <Stat label="Avg time inside (30 days)" value={duration(data.avgTurnaroundHours)} tone="stat-1" />
          <Link to="/gate/office" className="no-underline"><Stat label="At office (to map / enter qty)" value={data.atOffice} tone="stat-2" /></Link>
          <Link to="/weighment" className="no-underline"><Stat label="At weighbridge / unloading" value={data.atWeighbridge} tone="stat-3" /></Link>
          <Stat label="Cleared for gate out" value={data.readyForExit} tone="stat-4" />
        </div>
      )}
      <h2 className="font-bold mb-3">Quick gate in</h2>
      <div className="flex flex-wrap gap-2 mb-6">
        {Object.entries(GATE_PURPOSES).map(([k, p]) => (
          <Link key={k} to={`/gate/in?purpose=${k}`} className="pill">
            {p.label}{data?.byPurposeToday?.[k] ? <span className="ml-1 opacity-60">· {data.byPurposeToday[k]} today</span> : null}
          </Link>
        ))}
      </div>
      <h2 className="font-bold mb-3">Inside the premises now</h2>
      <Table
        rows={data?.inside || []}
        onRowClick={(r) => navigate(`/gate/entries/${r.id}`)}
        columns={[
          { key: "number", label: "Pass no." },
          { key: "vehicleNo", label: "Vehicle", render: (r) => r.vehicleNo || r.vehicleType || "—" },
          { key: "purpose", label: "Purpose", render: (r) => purposeLabel(r.purpose) },
          { key: "who", label: "Driver / visitor", render: who },
          { key: "party", label: "Party", render: (r) => r.party?.name || r.visitorCompany || "—" },
          { key: "inAt", label: "In at", render: (r) => dt(r.inAt) },
          { key: "hoursInside", label: "Inside for", render: (r) => <span className={r.overstay ? "text-red-600 font-bold" : ""}>{duration(r.hoursInside)}</span> },
          { key: "stage", label: "Stage", render: (r) => <StagePill entry={r} /> },
          { key: "out", label: "", render: (r) => r.canExit
            ? <Button onClick={(e) => { e.stopPropagation(); navigate(`/gate/entries/${r.id}#out`); }}>Gate out</Button>
            : <span className="text-xs opacity-60">not cleared</span> },
        ]}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Gate in (create / edit)

const EMPTY = {
  purpose: "PURCHASE_RECEIPT", gate: "", vehicleNo: "", vehicleType: "", transporter: "", driverName: "", driverPhone: "", driverLicense: "",
  visitorName: "", visitorCompany: "", visitorPhone: "", personToMeet: "", personsCount: 1, idProofType: "", idProofNo: "",
  partyId: "", refKey: "", partyDocNo: "", ewayBillNo: "", lrNo: "", sealNo: "", material: "", packages: "", weightIn: "",
  inAt: "", inRemarks: "",
};

export function GateInPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { bundle } = useBundle();
  const lists = bundle.lists || {};
  const [form, setForm] = useState(() => ({ ...EMPTY, purpose: params.get("purpose") || "PURCHASE_RECEIPT", inAt: nowLocal() }));
  const [docs, setDocs] = useState([]);
  const [lastVisit, setLastVisit] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const purpose = GATE_PURPOSES[form.purpose];

  useEffect(() => {
    if (!id) return;
    api(`/gate/entries/${id}`).then((r) => {
      const e = r.data;
      const next = { ...EMPTY };
      for (const k of Object.keys(EMPTY)) if (e[k] != null) next[k] = e[k];
      next.refKey = e.refType && e.refId ? `${e.refType}:${e.refId}` : "";
      next.inAt = nowLocal(new Date(e.inAt));
      next.weightIn = e.weightIn ?? "";
      setForm(next);
    }).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (!form.gate && lists.GATE?.length) set({ gate: lists.GATE[0].value });
  }, [lists.GATE]);

  useEffect(() => {
    if (!purpose?.refs?.length) return setDocs([]);
    const qs = new URLSearchParams({ purpose: form.purpose, ...(form.partyId ? { partyId: form.partyId } : {}) });
    api(`/gate/documents?${qs}`).then((r) => setDocs(r.data)).catch(() => setDocs([]));
  }, [form.purpose, form.partyId]);

  const parties = useMemo(() => {
    if (purpose?.party === "supplier") return bundle.suppliers || [];
    if (purpose?.party === "customer") return bundle.customers || [];
    const m = new Map();
    [...(bundle.customers || []), ...(bundle.suppliers || [])].forEach((p) => m.set(p.id, p));
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [purpose?.party, bundle.customers, bundle.suppliers]);

  async function checkVehicle() {
    if (!form.vehicleNo || id) return setLastVisit(null);
    try {
      const r = await api(`/gate/vehicles/${encodeURIComponent(form.vehicleNo)}/history`);
      const last = r.data[0];
      setLastVisit(last || null);
      // Returning vehicle: pre-fill driver/transporter details the guard would otherwise retype.
      if (last) {
        setForm((f) => ({
          ...f,
          vehicleType: f.vehicleType || last.vehicleType || "",
          transporter: f.transporter || last.transporter || "",
          driverName: f.driverName || last.driverName || "",
          driverPhone: f.driverPhone || last.driverPhone || "",
          driverLicense: f.driverLicense || last.driverLicense || "",
        }));
      }
    } catch { setLastVisit(null); }
  }

  async function submit(e) {
    e.preventDefault();
    setSaving(true); setError("");
    const [refType, refId] = form.refKey ? form.refKey.split(":") : [null, null];
    const body = {
      ...Object.fromEntries(Object.entries(form).filter(([k]) => !["refKey"].includes(k))),
      partyId: form.partyId || null,
      refType, refId,
      personsCount: Number(form.personsCount) || 1,
      packages: form.packages === "" ? null : Number(form.packages),
      weightIn: form.weightIn === "" ? null : Number(form.weightIn),
      inAt: form.inAt || undefined,
    };
    try {
      const r = await api(id ? `/gate/entries/${id}` : "/gate/entries", { method: id ? "PUT" : "POST", body });
      navigate(`/gate/entries/${r.data.id}`);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  const opts = (key, fallback = []) => (lists[key]?.length ? lists[key] : fallback.map((v) => ({ value: v, label: v })));
  const showPeople = PEOPLE_PURPOSES.includes(form.purpose);
  const onFoot = form.vehicleType === "On foot";

  return (
    <FormWorkspace
      title={id ? "Edit gate entry" : "Gate in"}
      subtitle="Record the vehicle or visitor as they enter. They stay on the “inside” list until marked out."
      backTo={id ? `/gate/entries/${id}` : "/gate"}
      backLabel="Back"
      onSubmit={submit}
      saving={saving}
      error={error}
    >
      <section className="form-section">
        <h3>Purpose of visit</h3>
        <div className="glass-card p-5 flex flex-wrap gap-2">
          {Object.entries(GATE_PURPOSES).map(([k, p]) => (
            <button key={k} type="button" onClick={() => set({ purpose: k, refKey: "", partyId: GATE_PURPOSES[k].party === purpose?.party ? form.partyId : "" })}
              className={`pill ${form.purpose === k ? "pill-dark" : "!text-[var(--card-ink)] !bg-white/50"}`}>
              {p.label}
            </button>
          ))}
        </div>
      </section>

      <SectionCard title="Gate & time">
        <Field label="Gate">
          <select value={form.gate} onChange={(e) => set({ gate: e.target.value })}>
            {opts("GATE", ["Main gate"]).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="In date & time"><input type="datetime-local" value={form.inAt} max={nowLocal()} onChange={(e) => set({ inAt: e.target.value })} /></Field>
      </SectionCard>

      <SectionCard title="Vehicle & driver">
        <Field label="Vehicle type">
          <select value={form.vehicleType} onChange={(e) => set({ vehicleType: e.target.value })}>
            <option value="">—</option>
            {opts("GATE_VEHICLE_TYPE", ["Truck", "Car", "Two-wheeler", "On foot"]).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {!onFoot && (
          <Field label={form.purpose === "VISITOR" ? "Vehicle number" : "Vehicle number *"}>
            <input value={form.vehicleNo} placeholder="TN 01 AB 1234" onChange={(e) => set({ vehicleNo: e.target.value.toUpperCase() })} onBlur={checkVehicle} />
          </Field>
        )}
        {lastVisit && (
          <div className="span-all text-xs text-[var(--card-muted)]">
            Last visit: {dt(lastVisit.inAt)} · {purposeLabel(lastVisit.purpose)} · {lastVisit.number} ({lastVisit.status}). Driver details filled in from that visit.
          </div>
        )}
        {!onFoot && <>
          <Field label="Transporter"><input value={form.transporter} onChange={(e) => set({ transporter: e.target.value })} /></Field>
          <Field label="Driver name"><input value={form.driverName} onChange={(e) => set({ driverName: e.target.value })} /></Field>
          <Field label="Driver mobile"><input inputMode="tel" value={form.driverPhone} onChange={(e) => set({ driverPhone: e.target.value })} /></Field>
          <Field label="Driving licence no."><input value={form.driverLicense} onChange={(e) => set({ driverLicense: e.target.value.toUpperCase() })} /></Field>
        </>}
      </SectionCard>

      {showPeople && (
        <SectionCard title={form.purpose === "EMPLOYEE" ? "Employee" : "Visitor"}>
          <Field label={form.purpose === "VISITOR" ? "Name *" : "Name"}><input value={form.visitorName} onChange={(e) => set({ visitorName: e.target.value })} /></Field>
          <Field label="Company / from"><input value={form.visitorCompany} onChange={(e) => set({ visitorCompany: e.target.value })} /></Field>
          <Field label="Mobile"><input inputMode="tel" value={form.visitorPhone} onChange={(e) => set({ visitorPhone: e.target.value })} /></Field>
          <Field label="Person to meet / department"><input value={form.personToMeet} onChange={(e) => set({ personToMeet: e.target.value })} /></Field>
          <Field label="No. of persons"><input type="number" min="1" value={form.personsCount} onChange={(e) => set({ personsCount: e.target.value })} /></Field>
          <Field label="ID proof">
            <select value={form.idProofType} onChange={(e) => set({ idProofType: e.target.value })}>
              <option value="">—</option>
              {opts("ID_PROOF", ["Aadhaar", "Driving licence"]).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          <Field label="ID number (last 4 digits is enough)"><input value={form.idProofNo} onChange={(e) => set({ idProofNo: e.target.value })} /></Field>
        </SectionCard>
      )}

      {GATE_FLOW_PURPOSES.includes(form.purpose) && (
        <section className="form-section">
          <h3>Next step</h3>
          <div className="glass-card p-5 text-sm text-[var(--card-ink)]">
            Only the vehicle and driver are recorded at the gate. The vehicle goes to the <b>office</b>, which maps the
            {form.purpose === "SALES_DISPATCH" ? " sales order" : " purchase order"} and decides whether it goes to the weighbridge.
          </div>
        </section>
      )}

      {purpose?.party && !GATE_FLOW_PURPOSES.includes(form.purpose) && (
        <SectionCard title="Party & documents">
          <Field label={purpose.party === "supplier" ? "Supplier" : purpose.party === "customer" ? "Customer" : "Party"}>
            <select value={form.partyId} onChange={(e) => set({ partyId: e.target.value, refKey: "" })}>
              <option value="">—</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          {purpose.refs.length > 0 && (
            <Field label="Against document">
              <select value={form.refKey} onChange={(e) => {
                const d = docs.find((x) => `${x.refType}:${x.id}` === e.target.value);
                set({ refKey: e.target.value, partyId: d?.partyId || form.partyId });
              }}>
                <option value="">— none —</option>
                {docs.map((d) => <option key={`${d.refType}:${d.id}`} value={`${d.refType}:${d.id}`}>{REF_LABEL[d.refType]} {d.number} · {d.party?.name} · {idate(d.date)}</option>)}
              </select>
            </Field>
          )}
          <Field label="Party's invoice / DC no."><input value={form.partyDocNo} onChange={(e) => set({ partyDocNo: e.target.value })} /></Field>
          <Field label="E-way bill no."><input value={form.ewayBillNo} onChange={(e) => set({ ewayBillNo: e.target.value })} /></Field>
          <Field label="LR / docket no."><input value={form.lrNo} onChange={(e) => set({ lrNo: e.target.value })} /></Field>
        </SectionCard>
      )}

      {!NO_MATERIAL.includes(form.purpose) && !GATE_FLOW_PURPOSES.includes(form.purpose) && (
        <SectionCard title="Material & weight">
          <Field label="Material description" className="span-all"><input value={form.material} onChange={(e) => set({ material: e.target.value })} /></Field>
          <Field label="Packages / bundles"><input type="number" min="0" value={form.packages} onChange={(e) => set({ packages: e.target.value })} /></Field>
          <Field label="Weight in (kg)"><input type="number" min="0" step="0.001" value={form.weightIn} onChange={(e) => set({ weightIn: e.target.value })} /></Field>
          <Field label="Seal no."><input value={form.sealNo} onChange={(e) => set({ sealNo: e.target.value })} /></Field>
        </SectionCard>
      )}

      <SectionCard title="Remarks">
        <Field label="Remarks at gate in" className="span-all"><textarea rows={2} value={form.inRemarks} onChange={(e) => set({ inRemarks: e.target.value })} /></Field>
      </SectionCard>
    </FormWorkspace>
  );
}

// ------------------------------------------------------------------ Register

export function GateRegisterPage() {
  const navigate = useNavigate();
  const [f, setF] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return { from: localToday(d), to: localToday(), purpose: "", status: "" };
  });
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      const qs = new URLSearchParams(Object.fromEntries(Object.entries({ ...f, q: search }).filter(([, v]) => v)));
      api(`/gate/entries?${qs}`).then((r) => setRows(r.data)).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [f, search]);

  function exportCsv() {
    const head = ["Pass no", "Purpose", "Status", "Gate", "Vehicle", "Vehicle type", "Driver", "Driver mobile", "Visitor", "Visitor company", "Party", "Document", "Party doc no", "E-way bill", "Material", "Weight in", "Weight out", "Net weight", "In at", "Out at", "Inside for"];
    const lines = rows.map((r) => [
      r.number, purposeLabel(r.purpose), r.status, r.gate, r.vehicleNo, r.vehicleType, r.driverName, r.driverPhone, r.visitorName, r.visitorCompany,
      r.party?.name, r.refNumber, r.partyDocNo, r.ewayBillNo, r.material, r.weightIn, r.weightOut, r.netWeight, dt(r.inAt), r.outAt ? dt(r.outAt) : "", duration(r.hoursInside),
    ].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `gate-register-${f.from}-to-${f.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div>
      <PageHeader
        title="Gate register"
        subtitle="Every gate entry: search by pass number, vehicle, driver, visitor, party or document."
        actions={<>
          <Link to="/gate/in" className="pill pill-dark"><Icon name="plus" size={16} /> Gate in</Link>
          <Button variant="glass" onClick={exportCsv}>Export CSV</Button>
        </>}
      />
      <ErrorText error={error} />
      <div className="glass-card p-4 mb-4 flex flex-wrap items-end gap-3">
        <Field label="From"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Field label="Purpose">
          <select value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>
            <option value="">All</option>
            {Object.entries(GATE_PURPOSES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">All</option><option value="IN">Inside</option><option value="OUT">Out</option><option value="CANCELLED">Cancelled</option>
          </select>
        </Field>
      </div>
      <Toolbar search={search} onSearch={setSearch} />
      <Table
        rows={rows}
        onRowClick={(r) => navigate(`/gate/entries/${r.id}`)}
        columns={[
          { key: "number", label: "Pass no." },
          { key: "purpose", label: "Purpose", render: (r) => purposeLabel(r.purpose) },
          { key: "vehicleNo", label: "Vehicle", render: (r) => r.vehicleNo || r.vehicleType || "—" },
          { key: "who", label: "Driver / visitor", render: who },
          { key: "party", label: "Party", render: (r) => r.party?.name || r.visitorCompany || "—" },
          { key: "refNumber", label: "Document", render: (r) => r.refNumber || "—" },
          { key: "inAt", label: "In", render: (r) => dt(r.inAt) },
          { key: "outAt", label: "Out", render: (r) => dt(r.outAt) },
          { key: "hoursInside", label: "Duration", render: (r) => r.status === "CANCELLED" ? "—" : duration(r.hoursInside) },
          { key: "netWeight", label: "Net wt", render: (r) => kg(r.netWeight) },
          { key: "status", label: "Status", render: (r) => (r.status === "IN" && r.stage ? <StagePill entry={r} /> : <GateStatus entry={r} />) },
        ]}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Entry detail, gate out, gate pass

function Info({ label, value }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-[var(--card-muted)] font-bold">{label}</div>
      <div className="font-medium text-[var(--card-ink)]">{value}</div>
    </div>
  );
}

export function GateEntryPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [row, setRow] = useState(null);
  const [error, setError] = useState("");
  const [out, setOut] = useState({ outAt: nowLocal(), weightOut: "", sealNo: "", ewayBillNo: "", lrNo: "", partyDocNo: "", refKey: "", outRemarks: "" });
  const [docs, setDocs] = useState([]);
  const [history, setHistory] = useState([]);
  const [saving, setSaving] = useState(false);

  async function load() {
    const r = await api(`/gate/entries/${id}`);
    setRow(r.data);
    if (window.location.hash === "#out") setTimeout(() => document.getElementById("out")?.scrollIntoView({ behavior: "smooth" }), 150);
    setOut((o) => ({ ...o, sealNo: r.data.sealNo || "", ewayBillNo: r.data.ewayBillNo || "", lrNo: r.data.lrNo || "", partyDocNo: r.data.partyDocNo || "" }));
    if (r.data.vehicleNo) api(`/gate/vehicles/${r.data.vehicleNo}/history`).then((h) => setHistory(h.data.filter((x) => x.id !== r.data.id))).catch(() => {});
    if (r.data.status === "IN" && GATE_PURPOSES[r.data.purpose]?.refs?.length) {
      const qs = new URLSearchParams({ purpose: r.data.purpose, ...(r.data.partyId ? { partyId: r.data.partyId } : {}) });
      api(`/gate/documents?${qs}`).then((d) => setDocs(d.data)).catch(() => {});
    }
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, [id]);

  async function gateOut(e) {
    e.preventDefault();
    setSaving(true); setError("");
    const [refType, refId] = out.refKey ? out.refKey.split(":") : [undefined, undefined];
    try {
      await api(`/gate/entries/${id}/out`, {
        method: "POST",
        body: {
          outAt: out.outAt, weightOut: out.weightOut === "" ? null : Number(out.weightOut), outRemarks: out.outRemarks,
          sealNo: out.sealNo, ewayBillNo: out.ewayBillNo, lrNo: out.lrNo, partyDocNo: out.partyDocNo, refType, refId,
        },
      });
      await load();
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  if (error && !row) return <ErrorText error={error} />;
  if (!row) return <PageLoader label="Loading…" />;
  const flow = GATE_FLOW_PURPOSES.includes(row.purpose) && Boolean(row.stage);
  const wIn = row.weightIn != null ? Number(row.weightIn) : null;
  const wOutPreview = out.weightOut !== "" ? Number(out.weightOut) : null;

  return (
    <div>
      <PageHeader
        title={`Gate pass ${row.number}`}
        subtitle={`${purposeLabel(row.purpose)} · ${row.vehicleNo || row.visitorName || row.driverName || ""}`}
        actions={<>
          {flow && row.status === "IN" && ["AT_OFFICE", "FIRST_WEIGH", "PROCESS"].includes(row.stage) && (
            row.stage === "AT_OFFICE" || !row.weighmentRequired || row.stage === "FIRST_WEIGH" && !row.firstWeight
              ? <Link to={`/gate/entries/${id}/office`} className="pill pill-dark">{row.stage === "PROCESS" ? (row.purpose === "SALES_DISPATCH" ? "Make invoice" : "Enter GRN") : "Office mapping"}</Link>
              : null
          )}
          {flow && row.weighmentRequired && row.status === "IN" && ["FIRST_WEIGH", "PROCESS"].includes(row.stage) && <Link to={row.stage === "FIRST_WEIGH" ? "/weighment/first" : "/weighment/second"} className="pill pill-dark">{row.stage === "FIRST_WEIGH" ? "First weight" : "Second weight"}</Link>}
          {row.weighSlipNo && <Link to={`/weighment/slip/${id}`} className="pill">Weighment slip</Link>}
          {row.status === "IN" && (!row.stage || row.stage === "AT_OFFICE") && <Link to={`/gate/entries/${id}/edit`} className="pill">Edit</Link>}
          {row.status === "IN" && (!row.stage || row.stage === "AT_OFFICE") && (
            <Button variant="danger" onClick={async () => {
              const reason = await promptDialog({ title: `Cancel gate entry ${row.number}?`, message: "The vehicle will be removed from the inside list.", label: "Reason", placeholder: "e.g. wrong vehicle number entered", required: true, minLength: 3, tone: "danger", confirmText: "Cancel entry", cancelText: "Keep" });
              if (!reason) return;
              try { await api(`/gate/entries/${id}/cancel`, { method: "POST", body: { reason } }); await load(); } catch (e) { setError(e.message); }
            }}>Cancel entry</Button>
          )}
          <Button variant="glass" onClick={() => window.print()}>Print gate pass</Button>
          <Link to="/gate" className="pill">Gate home</Link>
        </>}
      />
      <ErrorText error={error} />

      <div className="flex flex-wrap gap-2 mb-4">
        <GateStatus entry={row} />
        <span className="crumb-chip">In {dt(row.inAt)}{row.inBy ? ` · ${row.inBy}` : ""}</span>
        {row.outAt && <span className="crumb-chip">Out {dt(row.outAt)}{row.outBy ? ` · ${row.outBy}` : ""}</span>}
        {row.status !== "CANCELLED" && <span className="crumb-chip">{row.status === "IN" ? "Inside for" : "Stayed"} {duration(row.hoursInside)}</span>}
        {row.cancelReason && <span className="crumb-chip">Cancelled: {row.cancelReason}</span>}
      </div>

      {flow && <WorkflowSteps entry={row} />}
      {row.releaseReason && <div className="glass-card p-3 mb-4 text-sm text-[var(--card-ink)]">Released without document: <b>{row.releaseReason}</b></div>}
      {row.resultId && (
        <div className="glass-card p-4 mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--card-ink)]">
          <span>{row.resultType === "GRN" ? "Goods receipt" : "Sales invoice"} <b>{row.resultNumber}</b> was created from this vehicle (draft — confirm it to post stock{row.resultType === "SALES_INVOICE" ? " and accounts" : ""}).</span>
          <Link to={`${row.resultType === "GRN" ? "/purchase/grns" : "/sales/invoices"}/${row.resultId}`} className="pill pill-dark">Open {row.resultNumber}</Link>
        </div>
      )}
      {flow && row.lines?.length > 0 && (
        <div className="mb-4">
          <h2 className="font-bold mb-2">Items</h2>
          <Table rows={row.lines} columns={[
            { key: "item", label: "Item", render: (l) => l.product?.name },
            { key: "expected", label: "Expected", render: (l) => `${Number(l.expectedQty)} ${l.uomCode || ""}` },
            { key: "actual", label: row.purpose === "SALES_DISPATCH" ? "Loaded" : "Received", render: (l) => (l.actualQty != null ? <b>{Number(l.actualQty)} {l.uomCode || ""}</b> : "—") },
            { key: "rate", label: "Rate", render: (l) => Number(l.rate).toLocaleString("en-IN", { style: "currency", currency: "INR" }) },
            { key: "w", label: "", render: (l) => (l.byWeight ? <span className="status-pill bg-indigo-500/12 text-indigo-800"><i />by weighbridge</span> : "") },
          ]} />
        </div>
      )}
      {row.netWeight != null && row.grossWeight != null && (
        <div className="glass-card p-4 mb-4 flex flex-wrap gap-6 text-sm text-[var(--card-ink)]">
          <span>Gross <b>{kg(row.grossWeight)}</b></span><span>Tare <b>{kg(row.tareWeight)}</b></span>
          {Number(row.deductionKg) > 0 && <span>Deduction <b>{kg(row.deductionKg)}</b></span>}
          <span>Net <b>{kg(row.netWeight)}</b></span>
        </div>
      )}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Details</h2>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4 text-sm">
            <Info label="Gate" value={row.gate} />
            <Info label="Vehicle" value={row.vehicleNo} />
            <Info label="Vehicle type" value={row.vehicleType} />
            <Info label="Transporter" value={row.transporter} />
            <Info label="Driver" value={row.driverName} />
            <Info label="Driver mobile" value={row.driverPhone} />
            <Info label="Licence" value={row.driverLicense} />
            <Info label="Visitor" value={row.visitorName} />
            <Info label="From company" value={row.visitorCompany} />
            <Info label="Visitor mobile" value={row.visitorPhone} />
            <Info label="To meet" value={row.personToMeet} />
            <Info label="Persons" value={row.personsCount > 1 ? row.personsCount : null} />
            <Info label="ID proof" value={row.idProofType ? `${row.idProofType} ${row.idProofNo || ""}` : null} />
            <Info label="Party" value={row.party?.name} />
            <Info label="Document" value={row.refNumber ? <Link to={`${REF_PATH[row.refType]}/${row.refId}`}>{REF_LABEL[row.refType]} {row.refNumber}</Link> : null} />
            <Info label="Party invoice / DC" value={row.partyDocNo} />
            <Info label="E-way bill" value={row.ewayBillNo} />
            <Info label="LR no." value={row.lrNo} />
            <Info label="Seal no." value={row.sealNo} />
            <Info label="Material" value={row.material} />
            <Info label="Packages" value={row.packages} />
            <Info label="Weight in" value={row.weightIn != null ? kg(row.weightIn) : null} />
            <Info label="Weight out" value={row.weightOut != null ? kg(row.weightOut) : null} />
            <Info label="Net weight" value={row.netWeight != null ? kg(row.netWeight) : null} />
            <Info label="Remarks (in)" value={row.inRemarks} />
            <Info label="Remarks (out)" value={row.outRemarks} />
          </div>
        </Card>
        <Card>
          <h2 className="font-bold mb-3 text-[var(--card-ink)]">Previous visits of this vehicle</h2>
          {history.length === 0 && <div className="text-sm text-[var(--card-muted)]">First visit.</div>}
          {history.slice(0, 8).map((h) => (
            <Link key={h.id} to={`/gate/entries/${h.id}`} className="flex justify-between text-xs py-1.5 border-b border-slate-900/8 text-[var(--card-ink)]">
              <span>{h.number} · {purposeLabel(h.purpose)}</span><span>{idate(h.inAt)}</span>
            </Link>
          ))}
        </Card>
      </div>

      {row.status === "IN" && !row.canExit && (
        <div className="glass-card p-4 mt-5 text-sm text-[var(--card-ink)]">Not cleared for gate out yet — <b>{row.stageLabel}</b>.</div>
      )}
      {row.status === "IN" && row.canExit && (
        <form id="out" onSubmit={gateOut} className="mt-5">
          <section className="form-section">
            <h3>Gate out</h3>
            <div className="glass-card p-5">
              <div className="form-grid">
                <Field label="Out date & time"><input type="datetime-local" required value={out.outAt} max={nowLocal()} onChange={(e) => setOut({ ...out, outAt: e.target.value })} /></Field>
                {!NO_MATERIAL.includes(row.purpose) && !flow && <>
                  <Field label="Weight out (kg)"><input type="number" min="0" step="0.001" value={out.weightOut} onChange={(e) => setOut({ ...out, weightOut: e.target.value })} /></Field>
                  <Field label="Seal no."><input value={out.sealNo} onChange={(e) => setOut({ ...out, sealNo: e.target.value })} /></Field>
                  <Field label="E-way bill no."><input value={out.ewayBillNo} onChange={(e) => setOut({ ...out, ewayBillNo: e.target.value })} /></Field>
                  <Field label="LR / docket no."><input value={out.lrNo} onChange={(e) => setOut({ ...out, lrNo: e.target.value })} /></Field>
                </>}
                {docs.length > 0 && !row.refId && !flow && (
                  <Field label="Against document">
                    <select value={out.refKey} onChange={(e) => setOut({ ...out, refKey: e.target.value })}>
                      <option value="">— none —</option>
                      {docs.map((d) => <option key={`${d.refType}:${d.id}`} value={`${d.refType}:${d.id}`}>{REF_LABEL[d.refType]} {d.number} · {d.party?.name}</option>)}
                    </select>
                  </Field>
                )}
                <Field label="Remarks at gate out" className="span-all"><input value={out.outRemarks} onChange={(e) => setOut({ ...out, outRemarks: e.target.value })} /></Field>
                {wIn != null && wOutPreview != null && (
                  <div className="span-all text-sm text-[var(--card-ink)]">Net weight: <b>{kg(Math.abs(wIn - wOutPreview))}</b> ({wIn > wOutPreview ? "unloaded" : "loaded"})</div>
                )}
              </div>
              <div className="mt-4 flex justify-end">
                <button type="submit" className="pill pill-dark" disabled={saving}>{saving ? "Saving…" : "Mark gate out"}</button>
              </div>
            </div>
          </section>
        </form>
      )}

      {row.status === "OUT" && row.purpose === "PURCHASE_RECEIPT" && !row.stage && row.refType !== "GRN" && (
        <div className="glass-card p-4 mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--card-ink)]">
          <span>Material received at the gate. Record it in stock with a goods receipt note.</span>
          <Button onClick={() => navigate("/purchase/grns/new")}>Create GRN</Button>
        </div>
      )}
    </div>
  );
}
