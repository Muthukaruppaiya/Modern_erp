import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { AuthProvider } from "./context/AuthContext.jsx";
import Protected from "./app/Protected.jsx";
import AppShell from "./layouts/AppShell.jsx";
import LoginPage from "./pages/auth/LoginPage.jsx";
import RegisterPage from "./pages/auth/RegisterPage.jsx";
import DashboardPage from "./pages/dashboard/DashboardPage.jsx";
import { CompanyProfilePage, BranchesPage, FinancialYearsPage } from "./pages/company/CompanyPages.jsx";
import { UsersListPage, RolesPage, UserFormPage, UserHistoryPage } from "./pages/users/UsersPages.jsx";
import ProductsPage from "./pages/inventory/ProductsPage.jsx";
import ProductFormPage from "./pages/inventory/ProductFormPage.jsx";
import ProductHistoryPage from "./pages/inventory/ProductHistoryPage.jsx";
import SimpleMasterPage from "./pages/shared/SimpleMasterPage.jsx";
import MasterFormPage from "./pages/shared/MasterFormPage.jsx";
import MasterHistoryPage from "./pages/shared/MasterHistoryPage.jsx";
import { StockOnHandPage, LowStockPage, AdjustmentsPage, TransfersPage } from "./pages/inventory/StockPages.jsx";
import {
  SuppliersPage, NewSupplierPage, SupplierHistoryPage,
  CustomersPage, NewCustomerPage, CustomerHistoryPage,
  PurchaseOrdersPage, NewPurchaseOrderPage, PurchaseOrderHistoryPage,
  GrnPage, NewGrnPage, GrnHistoryPage,
  PurchaseInvoicesPage, NewPurchaseInvoicePage, PurchaseInvoiceHistoryPage,
  PurchaseReturnsPage, NewPurchaseReturnPage, PurchaseReturnHistoryPage,
  SupplierPaymentsPage, NewSupplierPaymentPage, SupplierPaymentHistoryPage,
  QuotationsPage, NewQuotationPage, QuotationHistoryPage,
  SalesOrdersPage, NewSalesOrderPage, SalesOrderHistoryPage,
  SalesInvoicesPage, NewSalesInvoicePage, SalesInvoiceHistoryPage,
  SalesReturnsPage, NewSalesReturnPage, SalesReturnHistoryPage,
  CustomerReceiptsPage, NewCustomerReceiptPage, CustomerReceiptHistoryPage,
} from "./pages/trade/TradeRoutes.jsx";
import SettingsPage from "./pages/settings/SettingsPage.jsx";
import NumberingPage from "./pages/settings/NumberingPage.jsx";
import LookupsPage from "./pages/settings/LookupsPage.jsx";
import {
  LeadsPage, LeadFormPage, LeadHistoryPage,
  OpportunitiesPage, OpportunityFormPage, OpportunityHistoryPage,
  TicketsPage, TicketFormPage, TicketHistoryPage,
} from "./pages/crm/CrmPages.jsx";
import {
  ProductionHomePage, BomsPage, BomFormPage, BomHistoryPage,
  WorkOrdersPage, WorkOrderFormPage, WorkOrderHistoryPage,
} from "./pages/production/ProductionPages.jsx";

function master(title, subtitle, path, fields, columns) {
  return {
    List: <SimpleMasterPage title={title} subtitle={subtitle} path={path} columns={columns} createPath={`${path}/new`} />,
    New: <MasterFormPage title={title} path={path} listPath={path} fields={fields} />,
    History: <MasterHistoryPage title={title} listPath={path} />,
  };
}

const cats = master("Categories", "Product grouping.", "/inventory/categories", [{ key: "name", label: "Name" }], [{ key: "name", label: "Name" }]);
const uoms = master("Units of measure", "NOS, KG, MTR and custom units.", "/inventory/uoms", [{ key: "code", label: "Code" }, { key: "name", label: "Name" }], [{ key: "code", label: "Code" }, { key: "name", label: "Name" }]);
const taxes = master("GST tax rates", "Rate used to split CGST/SGST or IGST.", "/inventory/tax-rates", [{ key: "name", label: "Name" }, { key: "rate", label: "Rate %", type: "number" }], [{ key: "name", label: "Name" }, { key: "rate", label: "Rate %" }]);
const wh = master("Warehouses", "Stock locations under the company.", "/inventory/warehouses", [{ key: "code", label: "Code" }, { key: "name", label: "Name" }], [{ key: "code", label: "Code" }, { key: "name", label: "Name" }]);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<Protected />}>
            <Route element={<AppShell />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/numbering" element={<NumberingPage />} />
              <Route path="/settings/lookups" element={<LookupsPage />} />
              <Route path="/crm/leads/new" element={<LeadFormPage />} />
              <Route path="/crm/leads/:id" element={<LeadHistoryPage />} />
              <Route path="/crm/leads" element={<LeadsPage />} />
              <Route path="/crm/opportunities/new" element={<OpportunityFormPage />} />
              <Route path="/crm/opportunities/:id" element={<OpportunityHistoryPage />} />
              <Route path="/crm/opportunities" element={<OpportunitiesPage />} />
              <Route path="/crm/tickets/new" element={<TicketFormPage />} />
              <Route path="/crm/tickets/:id" element={<TicketHistoryPage />} />
              <Route path="/crm/tickets" element={<TicketsPage />} />
              <Route path="/production" element={<ProductionHomePage />} />
              <Route path="/production/boms/new" element={<BomFormPage />} />
              <Route path="/production/boms/:id" element={<BomHistoryPage />} />
              <Route path="/production/boms" element={<BomsPage />} />
              <Route path="/production/work-orders/new" element={<WorkOrderFormPage />} />
              <Route path="/production/work-orders/:id" element={<WorkOrderHistoryPage />} />
              <Route path="/production/work-orders" element={<WorkOrdersPage />} />
              <Route path="/company" element={<Navigate to="/company/profile" replace />} />
              <Route path="/company/profile" element={<CompanyProfilePage />} />
              <Route path="/company/branches" element={<BranchesPage />} />
              <Route path="/company/financial-years" element={<FinancialYearsPage />} />
              <Route path="/users/new" element={<UserFormPage />} />
              <Route path="/users/roles" element={<RolesPage />} />
              <Route path="/users/:id" element={<UserHistoryPage />} />
              <Route path="/users" element={<UsersListPage />} />
              <Route path="/inventory" element={<Navigate to="/inventory/products" replace />} />
              <Route path="/inventory/products/new" element={<ProductFormPage />} />
              <Route path="/inventory/products/:id" element={<ProductHistoryPage />} />
              <Route path="/inventory/products" element={<ProductsPage />} />
              <Route path="/inventory/categories/new" element={cats.New} />
              <Route path="/inventory/categories/:id" element={cats.History} />
              <Route path="/inventory/categories" element={cats.List} />
              <Route path="/inventory/uoms/new" element={uoms.New} />
              <Route path="/inventory/uoms/:id" element={uoms.History} />
              <Route path="/inventory/uoms" element={uoms.List} />
              <Route path="/inventory/tax-rates/new" element={taxes.New} />
              <Route path="/inventory/tax-rates/:id" element={taxes.History} />
              <Route path="/inventory/tax-rates" element={taxes.List} />
              <Route path="/inventory/warehouses/new" element={wh.New} />
              <Route path="/inventory/warehouses/:id" element={wh.History} />
              <Route path="/inventory/warehouses" element={wh.List} />
              <Route path="/inventory/stock" element={<StockOnHandPage />} />
              <Route path="/inventory/low-stock" element={<LowStockPage />} />
              <Route path="/inventory/adjustments" element={<AdjustmentsPage />} />
              <Route path="/inventory/transfers" element={<TransfersPage />} />
              <Route path="/purchase" element={<Navigate to="/purchase/invoices" replace />} />
              <Route path="/purchase/suppliers/new" element={<NewSupplierPage />} />
              <Route path="/purchase/suppliers/:id" element={<SupplierHistoryPage />} />
              <Route path="/purchase/suppliers" element={<SuppliersPage />} />
              <Route path="/purchase/orders/new" element={<NewPurchaseOrderPage />} />
              <Route path="/purchase/orders/:id" element={<PurchaseOrderHistoryPage />} />
              <Route path="/purchase/orders" element={<PurchaseOrdersPage />} />
              <Route path="/purchase/grns/new" element={<NewGrnPage />} />
              <Route path="/purchase/grns/:id" element={<GrnHistoryPage />} />
              <Route path="/purchase/grns" element={<GrnPage />} />
              <Route path="/purchase/invoices/new" element={<NewPurchaseInvoicePage />} />
              <Route path="/purchase/invoices/:id" element={<PurchaseInvoiceHistoryPage />} />
              <Route path="/purchase/invoices" element={<PurchaseInvoicesPage />} />
              <Route path="/purchase/returns/new" element={<NewPurchaseReturnPage />} />
              <Route path="/purchase/returns/:id" element={<PurchaseReturnHistoryPage />} />
              <Route path="/purchase/returns" element={<PurchaseReturnsPage />} />
              <Route path="/purchase/payments/new" element={<NewSupplierPaymentPage />} />
              <Route path="/purchase/payments/:id" element={<SupplierPaymentHistoryPage />} />
              <Route path="/purchase/payments" element={<SupplierPaymentsPage />} />
              <Route path="/sales" element={<Navigate to="/sales/invoices" replace />} />
              <Route path="/sales/customers/new" element={<NewCustomerPage />} />
              <Route path="/sales/customers/:id" element={<CustomerHistoryPage />} />
              <Route path="/sales/customers" element={<CustomersPage />} />
              <Route path="/sales/quotations/new" element={<NewQuotationPage />} />
              <Route path="/sales/quotations/:id" element={<QuotationHistoryPage />} />
              <Route path="/sales/quotations" element={<QuotationsPage />} />
              <Route path="/sales/orders/new" element={<NewSalesOrderPage />} />
              <Route path="/sales/orders/:id" element={<SalesOrderHistoryPage />} />
              <Route path="/sales/orders" element={<SalesOrdersPage />} />
              <Route path="/sales/invoices/new" element={<NewSalesInvoicePage />} />
              <Route path="/sales/invoices/:id" element={<SalesInvoiceHistoryPage />} />
              <Route path="/sales/invoices" element={<SalesInvoicesPage />} />
              <Route path="/sales/returns/new" element={<NewSalesReturnPage />} />
              <Route path="/sales/returns/:id" element={<SalesReturnHistoryPage />} />
              <Route path="/sales/returns" element={<SalesReturnsPage />} />
              <Route path="/sales/payments/new" element={<NewCustomerReceiptPage />} />
              <Route path="/sales/payments/:id" element={<CustomerReceiptHistoryPage />} />
              <Route path="/sales/payments" element={<CustomerReceiptsPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </React.StrictMode>
);
