import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { Button, ErrorText, Field } from "../../components/ui.jsx";

export default function LoginPage() {
  const [email, setEmail] = useState("admin@demo-erp.local");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { refresh } = useAuth();

  useEffect(() => {
    const onMove = (e) => {
      document.documentElement.style.setProperty("--px", `${e.clientX}px`);
      document.documentElement.style.setProperty("--py", `${e.clientY}px`);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError("");
    try {
      await api("/auth/login", { method: "POST", body: { email, password } });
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
        <div className="cursor-spot" />
      </div>
      <div className="relative z-10 min-h-screen flex items-center justify-center p-6">
        <div className="glass-card w-full max-w-md p-8">
          <div className="brand-mark h-11 w-11 rounded-2xl bg-gradient-to-br from-sky-300/90 to-blue-500/80 text-white grid place-items-center font-extrabold mb-4">N</div>
          <h1 className="text-2xl font-semibold text-[var(--card-ink)] tracking-tight">Welcome back</h1>
          <p className="text-sm text-[var(--card-muted)] mb-6">Nexus ERP · Indian GST workspace</p>
          <ErrorText error={error} />
          <form onSubmit={submit} className="space-y-3">
            <Field label="Email"><input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required /></Field>
            <Field label="Password"><input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required /></Field>
            <Button type="submit" className="w-full justify-center mt-2">Sign in</Button>
          </form>
          <p className="text-sm mt-5 text-[var(--card-muted)]">New organisation? <Link className="underline text-[var(--card-ink)]" to="/register">Register company</Link></p>
        </div>
      </div>
    </>
  );
}
