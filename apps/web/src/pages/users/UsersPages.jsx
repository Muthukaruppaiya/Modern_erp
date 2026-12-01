import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Card, ErrorText, PageHeader, Table } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";
import { FormWorkspace, SectionCard, renderField } from "../../forms/FormLayout.jsx";
import { USER_SECTIONS, flattenSections } from "../../forms/catalog.js";
import { useBundle } from "../../hooks/useBundle.js";
import { MagneticCard } from "../../components/Interactive.jsx";
import { PageLoader } from "../../components/Loading.jsx";

export function UsersListPage() {
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    api("/users").then((u) => setUsers(u.data)).catch((e) => setError(e.message));
  }, []);
  return (
    <div>
      <PageHeader
        title="Users"
        subtitle="Company memberships. Invite opens a full create page."
        actions={<Link to="/users/new" className="pill pill-dark"><Icon name="plus" size={16} /> Invite user</Link>}
      />
      <ErrorText error={error} />
      <Table
        onRowClick={(r) => navigate(`/users/${r.id}`)}
        columns={[
          { key: "name", label: "Name" },
          { key: "email", label: "Email" },
          { key: "role", label: "Role" },
          { key: "status", label: "Status" },
        ]}
        rows={users}
      />
    </div>
  );
}

export function UserFormPage() {
  const navigate = useNavigate();
  const { bundle, error: bundleError } = useBundle();
  const [form, setForm] = useState(() => flattenSections(USER_SECTIONS));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!bundle.roles?.length) return;
    setForm((f) => ({ ...f, roleId: f.roleId || bundle.roles[0]?.id || "" }));
  }, [bundle]);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/users", { method: "POST", body: { name: form.name, email: form.email, password: form.password, phone: form.phone, roleId: form.roleId } });
      navigate("/users");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <FormWorkspace title="New user" subtitle="Login plus HR profile. Access is isolated per company." backTo="/users" onSubmit={submit} saving={saving} error={error || bundleError}>
      {USER_SECTIONS.map((s) => (
        <SectionCard key={s.title} title={s.title}>
          {s.fields.map((f) => renderField(f, form, setForm, bundle))}
        </SectionCard>
      ))}
    </FormWorkspace>
  );
}

export function UserHistoryPage() {
  const { id } = useParams();
  const [row, setRow] = useState(null);
  useEffect(() => {
    api("/users").then((r) => setRow((r.data || []).find((u) => u.id === id) || null));
  }, [id]);
  if (!row) return <PageLoader label="Loading user…" />;
  return (
    <div>
      <PageHeader title={row.name} subtitle={row.email} actions={<Link to="/users" className="pill">All users</Link>} />
      <MagneticCard className="p-5">
        <div className="history-rail">
          <div className="history-item"><span className="history-dot" /><div><div className="font-semibold">Role {row.role}</div><div className="text-xs text-[var(--card-muted)]">Status {row.status}</div></div></div>
        </div>
      </MagneticCard>
    </div>
  );
}

export function RolesPage() {
  const [roles, setRoles] = useState([]);
  const [perms, setPerms] = useState([]);
  const [error, setError] = useState("");
  async function load() {
    const [r, p] = await Promise.all([api("/roles"), api("/permissions")]);
    setRoles(r.data); setPerms(p.data);
  }
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);
  return (
    <div>
      <PageHeader title="Roles & permissions" subtitle="Admin, Manager and Staff are seeded. Tick modules for each role." />
      <ErrorText error={error} />
      <div className="space-y-4">
        {roles.map((r) => (
          <Card key={r.id}>
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="font-semibold">{r.name}</div>
                {r.isSystem && <div className="text-xs text-slate-500">System role</div>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {perms.map((p) => {
                const on = r.permissions.includes(p.key);
                return (
                  <button
                    key={p.key}
                    type="button"
                    className={`px-2.5 py-1 rounded-full text-xs ${on ? "bg-slate-900 text-white" : "bg-white/50 text-slate-600"}`}
                    onClick={async () => {
                      const keys = on ? r.permissions.filter((k) => k !== p.key) : [...r.permissions, p.key];
                      await api(`/roles/${r.id}/permissions`, { method: "PUT", body: { keys } });
                      await load();
                    }}
                  >
                    {p.key}
                  </button>
                );
              })}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
