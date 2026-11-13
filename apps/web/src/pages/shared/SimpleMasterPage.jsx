import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { ErrorText, PageHeader, Table } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";

export default function SimpleMasterPage({ title, subtitle, path, columns, createPath }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    api(path).then((r) => setRows(r.data)).catch((e) => setError(e.message));
  }, [path]);

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={<Link to={createPath} className="pill pill-dark"><Icon name="plus" size={16} /> Add</Link>}
      />
      <ErrorText error={error} />
      <Table columns={columns} rows={rows} onRowClick={(r) => navigate(`${createPath.replace(/\/new$/, "")}/${r.id}`)} />
    </div>
  );
}
