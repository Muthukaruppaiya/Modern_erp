import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { Button, ErrorText, Field } from "../../components/ui.jsx";

export default function RegisterPage() {
  const [form, setForm] = useState({
    legalName: "", tradeName: "", gstin: "", pan: "", stateCode: "33", name: "", email: "", password: "",
  });
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError("");
    try {
      const body = { ...form, gstin: form.gstin || undefined };
      const { data } = await api("/auth/register", { method: "POST", body });
      localStorage.setItem("erp_company_id", data.companyId);
      await refresh();
      navigate("/");
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <div className="liquid-bg" aria-hidden>
        <div className="orb orb-a" /><div className="orb orb-b" /><div className="orb orb-c" />
      </div>
      <div className="relative z-10 min-h-screen flex items-center justify-center p-6">
        <div className="glass-card w-full max-w-2xl p-8">
          <h1 className="text-2xl font-semibold text-[var(--card-ink)]">Register company</h1>
          <p className="text-sm text-[var(--card-muted)] mb-5">Creates organisation, GST profile, April–March FY, Admin user and tax masters.</p>
          <ErrorText error={error} />
          <form onSubmit={submit} className="grid grid-cols-2 gap-3">
            <Field label="Legal name"><input required value={form.legalName} onChange={set("legalName")} /></Field>
            <Field label="Trade name"><input value={form.tradeName} onChange={set("tradeName")} /></Field>
            <Field label="GSTIN"><input value={form.gstin} onChange={set("gstin")} /></Field>
            <Field label="PAN"><input value={form.pan} onChange={set("pan")} /></Field>
            <Field label="State code"><input required value={form.stateCode} onChange={set("stateCode")} /></Field>
            <Field label="Admin name"><input required value={form.name} onChange={set("name")} /></Field>
            <Field label="Admin email"><input required type="email" value={form.email} onChange={set("email")} /></Field>
            <Field label="Password"><input required type="password" value={form.password} onChange={set("password")} /></Field>
            <div className="col-span-2 mt-1"><Button type="submit">Create workspace</Button></div>
          </form>
          <p className="text-sm mt-4"><Link className="underline" to="/login">Back to sign in</Link></p>
        </div>
      </div>
    </>
  );
}
