import { Link, useParams } from "react-router-dom";
import { PageHeader } from "../../components/ui.jsx";
import { MagneticCard } from "../../components/Interactive.jsx";

export default function MasterHistoryPage({ title, listPath }) {
  const { id } = useParams();
  return (
    <div>
      <PageHeader title={`${title} history`} subtitle={`Record ${id}`} actions={<Link to={listPath} className="pill">Back to list</Link>} />
      <MagneticCard className="p-5">
        <div className="history-rail">
          <div className="history-item">
            <span className="history-dot" />
            <div>
              <div className="font-semibold">Created in this company</div>
              <div className="text-xs text-[var(--card-muted)]">Open the list to add another. Edit will come on this record next.</div>
            </div>
          </div>
        </div>
      </MagneticCard>
    </div>
  );
}
