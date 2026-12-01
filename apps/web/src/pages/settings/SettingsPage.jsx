import { PageHeader } from "../../components/ui.jsx";
import { MagneticLink } from "../../components/Interactive.jsx";
import { Icon } from "../../components/Icons.jsx";

const GROUPS = [
  {
    title: "Company",
    hint: "Organisation identity and books",
    items: [
      { to: "/company/profile", label: "Company profile", desc: "Legal name, GSTIN, address" },
      { to: "/company/branches", label: "Branches", desc: "Locations under this company" },
      { to: "/company/financial-years", label: "Financial years", desc: "FY start, end and lock" },
      { to: "/settings/numbering", label: "Numbering & prefixes", desc: "SKU, customer, supplier, CRM, BOM, work orders" },
      { to: "/settings/lookups", label: "Dropdown lists", desc: "Brands, GST types, lead sources — all form choices" },
      { to: "/settings/preferences", label: "Print, approvals & weighbridge", desc: "Logo, bank details, terms, PO approval limit, scale port" },
      { to: "/settings/import", label: "Import from Excel", desc: "Products, customers, suppliers, opening stock" },
    ],
  },
  {
    title: "Users & access",
    hint: "Who can sign in and what they can do",
    items: [
      { to: "/users", label: "Users", desc: "Create logins and assign companies" },
      { to: "/users/roles", label: "Roles & permissions", desc: "Admin, accountant, store, sales" },
      { to: "/account", label: "My account & password", desc: "Change your password, sign out other devices" },
    ],
  },
  {
    title: "Masters",
    hint: "Shared lists used by inventory and trade",
    items: [
      { to: "/inventory/categories", label: "Categories", desc: "Product grouping" },
      { to: "/inventory/uoms", label: "Units of measure", desc: "NOS, KG, MTR and custom UOMs" },
      { to: "/inventory/tax-rates", label: "GST tax rates", desc: "CGST/SGST and IGST split" },
      { to: "/inventory/warehouses", label: "Warehouses", desc: "Stock locations" },
    ],
  },
];

export default function SettingsPage() {
  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Company, users, roles and master data live here. Day-to-day stock and invoices stay in Operations."
      />
      <div className="space-y-6">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <div className="mb-3 px-1">
              <h2 className="font-bold text-[#0b1b33] tracking-tight">{g.title}</h2>
              <p className="text-xs text-[#5b7390] font-medium">{g.hint}</p>
            </div>
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {g.items.map((item) => (
                <MagneticLink key={item.to} to={item.to} className="p-5 block">
                  <div className="flex items-center gap-2 text-[var(--card-muted)] mb-2">
                    <Icon name="settings" size={16} />
                    <span className="text-[11px] font-bold uppercase tracking-wider">Open</span>
                  </div>
                  <div className="text-lg font-extrabold tracking-tight">{item.label}</div>
                  <div className="hairline" />
                  <p className="text-xs text-[var(--card-muted)] font-medium">{item.desc}</p>
                </MagneticLink>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
