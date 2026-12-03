import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { confirmDialog } from "../../components/Feedback.jsx";
import { Button, ErrorText, PageHeader, Status, Table, Toolbar, idate, inr } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";

export default function DocumentPage({
  title,
  subtitle,
  path,
  createPath,
  historyBase,
}) {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState("date");
  const [sortDir, setSortDir] = useState("desc");

  async function load() {
    const list = await api(path);
    setRows(list.data || []);
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [path]);

  function sortBy(key) {
    setSortDir(sortKey === key && sortDir === "asc" ? "desc" : "asc");
    setSortKey(key);
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    const list = rows.filter((r) =>
      !q ||
      String(r.number || "").toLowerCase().includes(q) ||
      String(r.party?.name || "").toLowerCase().includes(q) ||
      String(r.status || "").toLowerCase().includes(q)
    );
    return [...list].sort((a, b) => {
      const av = a[sortKey] ?? a.party?.name ?? "";
      const bv = b[sortKey] ?? b.party?.name ?? "";
      const cmp = String(av).localeCompare(String(bv), "en", { numeric: true });
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [rows, search, sortKey, sortDir]);

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={<Link to={createPath} className="pill pill-dark"><Icon name="plus" size={16} /> Add</Link>}
      />
      <ErrorText error={error} />
      <Toolbar search={search} onSearch={setSearch} />
      <Table
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={sortBy}
        onRowClick={(r) => navigate(`${historyBase}/${r.id}`)}
        columns={[
          { key: "number", label: "Number" },
          { key: "party", label: "Party", render: (r) => r.party?.name },
          { key: "date", label: "Date", render: (r) => idate(r.date) },
          { key: "grandTotal", label: "Amount", render: (r) => inr(r.grandTotal ?? r.amount) },
          ...(rows.some((r) => r.paidAmount != null)
            ? [{ key: "balance", label: "Balance due", render: (r) => (r.status === "CONFIRMED" ? inr(Number(r.grandTotal) - Number(r.paidAmount)) : "—") }]
            : []),
          { key: "cgst", label: "CGST", render: (r) => (r.cgst != null ? inr(r.cgst) : "—") },
          { key: "sgst", label: "SGST", render: (r) => (r.sgst != null ? inr(r.sgst) : "—") },
          { key: "igst", label: "IGST", render: (r) => (r.igst != null ? inr(r.igst) : "—") },
          { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
          ...(path === "/sales/quotations"
            ? [{ key: "response", label: "Customer", render: (r) => (r.response ? <Status value={{ ACCEPTED: "ACCEPTED", CHANGES: "CHANGES ASKED", DECLINED: "DECLINED" }[r.response]} /> : r.viewedAt ? <span className="text-xs">Viewed {idate(r.viewedAt)}</span> : r.sentAt ? <span className="text-xs opacity-70">Sent {idate(r.sentAt)}</span> : <span className="text-xs opacity-50">Not sent</span>) }]
            : []),
          {
            key: "actions",
            label: "",
            render: (r) =>
              r.status === "DRAFT" ? (
                <Button
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (!(await confirmDialog({ title: `Confirm ${r.number}?`, message: "Stock and ledger entries are posted on confirmation.", confirmText: "Confirm" }))) return;
                    try {
                      await api(`${path}/${r.id}/confirm`, { method: "POST" });
                      await load();
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                >
                  Confirm
                </Button>
              ) : r.status === "CONFIRMED" ? (
                <Button
                  variant="ghost"
                  className="!text-[var(--card-ink)]"
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (!(await confirmDialog({ title: `Cancel ${r.number}?`, message: "Any stock and ledger postings will be reversed. This cannot be undone.", tone: "danger", confirmText: "Cancel document", cancelText: "Keep" }))) return;
                    try {
                      await api(`${path}/${r.id}/cancel`, { method: "POST" });
                      await load();
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                >
                  Cancel
                </Button>
              ) : null,
          },
        ]}
        rows={filtered}
      />
    </div>
  );
}
