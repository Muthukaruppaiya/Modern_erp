import { useEffect, useState } from "react";
import { api } from "../../services/api/client.js";
import { Button, Card, Field, Modal, PageHeader, Table, ErrorText } from "../../components/ui.jsx";

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", email: "", password: "", roleId: "" });

  async function load() {
    const [u, r] = await Promise.all([api("/users"), api("/roles")]);
    setUsers(u.data);
    setRoles(r.data);
    if (!form.roleId && r.data[0]) setForm((f) => ({ ...f, roleId: r.data[0].id }));
  }

  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  return (
    <div>
      <PageHeader
        title="Users & roles"
        subtitle="Module-level permissions. Admin, Manager and Staff are seeded per company."
        actions={<Button onClick={() => setOpen(true)}>Add user</Button>}
      />
      <ErrorText error={error} />
      <Table
        columns={[
          { key: "name", label: "Name" },
          { key: "email", label: "Email" },
          { key: "role", label: "Role" },
          { key: "status", label: "Status" },
        ]}
        rows={users}
      />
      <h2 className="font-medium mt-8 mb-2">Roles</h2>
      <div className="grid gap-3">
        {roles.map((r) => (
          <Card key={r.id}>
            <div className="font-medium">{r.name}</div>
            <div className="text-xs text-slate-500 mt-1">{r.permissions.join(", ")}</div>
          </Card>
        ))}
      </div>
      {open && (
        <Modal title="New user" onClose={() => setOpen(false)}>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api("/users", { method: "POST", body: form });
                setOpen(false);
                await load();
              } catch (err) { setError(err.message); }
            }}
          >
            <Field label="Name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Email"><input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Password"><input required type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <Field label="Role">
              <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
            <Button type="submit">Create</Button>
          </form>
        </Modal>
      )}
    </div>
  );
}
