import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api/client.js";
import { ErrorText, PageHeader, Table, Toolbar, inr } from "../../components/ui.jsx";
import { Icon } from "../../components/Icons.jsx";

export default function ProductsPage() {
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    api("/inventory/products?pageSize=200").then((p) => setProducts(p.data)).catch((e) => setError(e.message));
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return products.filter((r) => !q || r.name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q) || (r.barcode || "").includes(q));
  }, [products, search]);

  return (
    <div>
      <PageHeader
        title="Products"
        subtitle="List of SKUs. Create on a full page. Open a row for history."
        actions={
          <Link to="/inventory/products/new" className="pill pill-dark">
            <Icon name="plus" size={16} /> Add product
          </Link>
        }
      />
      <ErrorText error={error} />
      <Toolbar search={search} onSearch={setSearch} />
      <Table
        onRowClick={(r) => navigate(`/inventory/products/${r.id}`)}
        columns={[
          { key: "sku", label: "SKU" },
          { key: "name", label: "Name" },
          { key: "barcode", label: "Barcode" },
          { key: "hsnSac", label: "HSN/SAC" },
          { key: "uom", label: "UOM", render: (r) => r.uom?.code },
          { key: "tax", label: "GST", render: (r) => r.taxRate?.name },
          { key: "salePrice", label: "Sale", render: (r) => inr(r.salePrice) },
          { key: "reorderLevel", label: "Reorder" },
        ]}
        rows={filtered}
      />
    </div>
  );
}
