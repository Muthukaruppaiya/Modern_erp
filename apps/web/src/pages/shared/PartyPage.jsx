import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { ErrorText, PageHeader, Table, Toolbar } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";

export default function PartyPage({ kind }) {
  const isSupplier = kind === "supplier";
  const navigate = useNavigate();
  const create = isSupplier ? "/purchase/suppliers/new" : "/sales/customers/new";
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    api(`/parties?type=${kind}&pageSize=200`).then((r) => setRows(r.data)).catch((e) => setError(e.message));
  }, [kind]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return rows.filter((r) => !q || r.name.toLowerCase().includes(q) || (r.gstin || "").toLowerCase().includes(q));
  }, [rows, search]);

  return (
    <div>
      <PageHeader
        title={isSupplier ? "Suppliers" : "Customers"}
        subtitle="Open a row for history. Add opens a full master page."
        actions={<Link to={create} className="pill pill-dark"><Icon name="plus" size={16} /> Add</Link>}
      />
      <ErrorText error={error} />
      <Toolbar search={search} onSearch={setSearch} />
      <Table
        onRowClick={(r) => navigate(`${isSupplier ? "/purchase/suppliers" : "/sales/customers"}/${r.id}`)}
        columns={[
          { key: "code", label: "Number" },
          { key: "name", label: "Name" },
          { key: "gstin", label: "GSTIN" },
          { key: "stateCode", label: "State" },
          { key: "phone", label: "Phone" },
          { key: "city", label: "City" },
        ]}
        rows={filtered}
      />
    </div>
  );
}
