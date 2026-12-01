import { useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, Card, Field, PageHeader } from "../../components/ui.jsx";
import { toast } from "../../components/Feedback.jsx";
import { useAuth } from "../../context/AuthContext.jsx";

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Za-z]/.test(pw) && /\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  return Math.min(4, s);
}
const LABELS = ["Too weak", "Weak", "Fair", "Good", "Strong"];

export default function AccountPage() {
  const { user, company } = useAuth();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const st = strength(pw);
  const mismatch = pw2 && pw !== pw2;

  async function submit(e) {
    e.preventDefault();
    if (pw !== pw2) return toast.error("The two new passwords do not match");
    setBusy(true);
    try {
      await api("/auth/password", { method: "POST", body: { currentPassword: cur, newPassword: pw }, silent: true });
      toast.success("Password changed. Other devices have been signed out.");
      setCur(""); setPw(""); setPw2("");
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="My account" subtitle="Your sign-in details and password." />
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <h2 className="font-bold mb-3">Profile</h2>
          <div className="text-sm space-y-2">
            <div><span className="text-[var(--card-muted)]">Name</span><div className="font-semibold">{user?.name}</div></div>
            <div><span className="text-[var(--card-muted)]">Email</span><div className="font-semibold">{user?.email}</div></div>
            <div><span className="text-[var(--card-muted)]">Role in {company?.tradeName || company?.legalName}</span><div className="font-semibold">{company?.role}</div></div>
          </div>
          <h2 className="font-bold mt-5 mb-2">Security in place</h2>
          <ul className="text-sm list-disc pl-4 space-y-1">
            <li>5 wrong passwords lock the account for 15 minutes.</li>
            <li>Changing your password signs out every other device.</li>
            <li>Sessions expire after 7 days; cookies are HTTP-only.</li>
            <li>Passwords are stored as bcrypt hashes — nobody can read them.</li>
          </ul>
        </Card>
        <Card>
          <h2 className="font-bold mb-3">Change password</h2>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Field label="Current password"><input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required /></Field>
            <Field label="New password">
              <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
              {pw && (
                <div className="mt-1.5">
                  <div className="pw-meter"><i style={{ width: `${(st + 1) * 20}%` }} data-level={st} /></div>
                  <div className="text-xs mt-1 text-[var(--card-muted)]">{LABELS[st]} · at least 8 characters with letters and numbers</div>
                </div>
              )}
            </Field>
            <Field label="Repeat new password">
              <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
              {mismatch && <div className="text-xs mt-1 text-red-600">Does not match</div>}
            </Field>
            <div><Button disabled={busy || !cur || !pw || mismatch}>{busy ? "Saving…" : "Change password"}</Button></div>
          </form>
        </Card>
      </div>
    </div>
  );
}
