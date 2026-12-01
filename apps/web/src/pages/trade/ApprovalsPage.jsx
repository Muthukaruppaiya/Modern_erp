import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { Card, PageHeader, Status, Table, idate, inr } from "../../components/ui.jsx";
import { PageLoader } from "../../components/Loading.jsx";

/** Purchase orders waiting for (or bounced by) approval. */
export default function ApprovalsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api("/purchase/approvals").then(setData).catch((e) => setError(e.message)); }, []);
  if (error) return <div className="text-red-600">{error}</div>;
  if (!data) return <PageLoader label="Loading approvals…" />;
  const pending = data.data.filter((r) => r.approvalStatus === "PENDING");
  const rejected = data.data.filter((r) => r.approvalStatus === "REJECTED");
  const cols = [
    { key: "number", label: "PO" },
    { key: "party", label: "Supplier", render: (r) => r.party?.name },
    { key: "date", label: "Date", render: (r) => idate(r.date) },
    { key: "grandTotal", label: "Amount", render: (r) => <b>{inr(r.grandTotal)}</b> },
    { key: "approvalStatus", label: "Approval", render: (r) => <Status value={r.approvalStatus === "PENDING" ? "AWAITING APPROVAL" : r.approvalStatus} /> },
    { key: "approvalNote", label: "Note", render: (r) => r.approvalNote || "—" },
  ];
  return (
    <div>
      <PageHeader
        title="PO approvals"
        subtitle={data.limit > 0
          ? `Purchase orders above ${inr(data.limit)} need approval before they are confirmed.${data.canApprove ? " Open one to approve or reject it." : ""}`
          : "PO approval is off. Set a limit under Settings › Print, approvals & weighbridge."}
        actions={<Link className="pill" to="/settings/preferences">Approval limit</Link>}
      />
      {data.limit > 0 && (
        <div className="flex flex-col gap-5">
          <div>
            <h2 className="font-bold mb-2 text-[var(--ink,#0f2744)]">Waiting for approval · {pending.length}</h2>
            <Table rows={pending} columns={cols} onRowClick={(r) => navigate(`/purchase/orders/${r.id}`)} exportName="PO approvals pending" />
          </div>
          {rejected.length > 0 && (
            <div>
              <h2 className="font-bold mb-2">Rejected — edit and resubmit · {rejected.length}</h2>
              <Table rows={rejected} columns={cols} onRowClick={(r) => navigate(`/purchase/orders/${r.id}`)} exportName="PO approvals rejected" />
            </div>
          )}
        </div>
      )}
      {data.limit === 0 && <Card><p className="text-sm">No approval limit is set, so every purchase order can be confirmed directly.</p></Card>}
    </div>
  );
}
