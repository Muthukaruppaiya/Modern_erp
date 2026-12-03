import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { AuthProvider } from "./context/AuthContext.jsx";
import { FeedbackProvider } from "./components/Feedback.jsx";
import Protected from "./app/Protected.jsx";
import AppShell from "./layouts/AppShell.jsx";
import LoginPage from "./pages/auth/LoginPage.jsx";
import RegisterPage from "./pages/auth/RegisterPage.jsx";
import DashboardPage from "./pages/dashboard/DashboardPage.jsx";
import { CompanyProfilePage, BranchesPage, BranchFormPage, FinancialYearsPage } from "./pages/company/CompanyPages.jsx";
import { UsersListPage, RolesPage, UserFormPage, UserHistoryPage } from "./pages/users/UsersPages.jsx";
import ProductsPage from "./pages/inventory/ProductsPage.jsx";
import ProductFormPage from "./pages/inventory/ProductFormPage.jsx";
import ProductHistoryPage from "./pages/inventory/ProductHistoryPage.jsx";
import SimpleMasterPage from "./pages/shared/SimpleMasterPage.jsx";
import MasterFormPage from "./pages/shared/MasterFormPage.jsx";
import MasterHistoryPage from "./pages/shared/MasterHistoryPage.jsx";
import { StockOnHandPage, LowStockPage, AdjustmentsPage, TransfersPage, AdjustmentFormPage, AdjustmentViewPage, TransferFormPage, TransferViewPage, BinsPage, BinFormPage } from "./pages/inventory/StockPages.jsx";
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
import ImportPage from "./pages/settings/ImportPage.jsx";
import PreferencesPage from "./pages/settings/PreferencesPage.jsx";
import AccountPage from "./pages/settings/AccountPage.jsx";
import ApprovalsPage from "./pages/trade/ApprovalsPage.jsx";
import PrintDocumentPage from "./pages/shared/PrintDocumentPage.jsx";
import { CustomerQuotePage } from "./pages/sales/QuotationShare.jsx";
import {
  ReportsHomePage, StockSummaryPage, StockLedgerReportPage, StockByWarehousePage, StockAgeingPage, NonMovingPage,
  TradeRegisterPage, HsnSummaryPage, ItemProfitPage, CashFlowPage, ExpenseAnalysisPage,
} from "./pages/reports/ReportsPages.jsx";
import {
  PurchaseRequestsPage, PrFormPage, PrViewPage, RfqListPage, RfqNewPage, RfqViewPage, RfqPrintPage, SupplierQuotePage, DirectPoPage,
} from "./pages/purchase/SourcingPages.jsx";
import AnalyticsPage from "./pages/dashboard/AnalyticsPage.jsx";
import { BatchesPage, ValuationPage, TracePage } from "./pages/inventory/LotPages.jsx";
import { QcQueuePage, QcInspectionPage, QcReportPage, QcFormsPage, QcFormEditorPage } from "./pages/qc/QcPages.jsx";
import {
  CostCentresPage, CostCentreFormPage, CostCentrePlPage, BranchPlPage, BudgetsPage, BudgetFormPage, BudgetReportPage,
  TdsSectionsPage, TdsRegisterPage, TcsRegisterPage,
} from "./pages/finance/PlanningPages.jsx";
import {
  LeadsPage, LeadFormPage, LeadHistoryPage,
  OpportunitiesPage, OpportunityFormPage, OpportunityHistoryPage,
  TicketsPage, TicketFormPage, TicketHistoryPage,
} from "./pages/crm/CrmPages.jsx";
import {
  ProductionHomePage, BomsPage, BomFormPage, BomHistoryPage,
  WorkOrdersPage, WorkOrderFormPage, WorkOrderHistoryPage,
} from "./pages/production/ProductionPages.jsx";
import {
  FinanceHomePage, AccountsPage, AccountFormPage, JournalsPage, JournalFormPage, JournalViewPage,
  ExpensesPage, ExpenseFormPage, LedgerPage, CashBankBookPage, PartyLedgerPage, DayBookPage,
  TrialBalancePage, ProfitLossPage, BalanceSheetPage, AgingPage, GstSummaryPage, BankReconciliationPage,
} from "./pages/finance/FinancePages.jsx";
import { GateHomePage, GateInPage, GateRegisterPage, GateEntryPage } from "./pages/gate/GatePages.jsx";
import { OfficeDeskPage, OfficeMapPage, WeighSlipPage } from "./pages/gate/GateWorkflowPages.jsx";
import { WeighmentHomePage, FirstWeightPage, SecondWeightPage, WeighmentReportsPage } from "./pages/weighment/WeighmentPages.jsx";
import { HrHomePage, EmployeesPage, EmployeeFormPage, EmployeeProfilePage } from "./pages/hr/HrPages.jsx";
import { AttendancePage, AttendanceRegisterPage, LeavesPage, HolidaysPage, HolidayFormPage, LeaveApplyPage } from "./pages/hr/HrTimePages.jsx";
import { PayrollRunsPage, PayrollRunPage, PayslipPage, HrReportsPage } from "./pages/hr/PayrollPages.jsx";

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
    <FeedbackProvider>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/quote/:token" element={<SupplierQuotePage />} />
          <Route path="/q/:token" element={<CustomerQuotePage />} />
          <Route element={<Protected />}>
            <Route path="/print/:kind/:id" element={<PrintDocumentPage />} />
            <Route path="/rfq-print/:id/:sid" element={<RfqPrintPage />} />
            <Route element={<AppShell />}>
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/reports" element={<ReportsHomePage />} />
              <Route path="/reports/stock-summary" element={<StockSummaryPage />} />
              <Route path="/reports/stock-ledger" element={<StockLedgerReportPage />} />
              <Route path="/reports/stock-by-warehouse" element={<StockByWarehousePage />} />
              <Route path="/reports/stock-ageing" element={<StockAgeingPage />} />
              <Route path="/reports/non-moving" element={<NonMovingPage />} />
              <Route path="/reports/register/:kind" element={<TradeRegisterPage />} />
              <Route path="/reports/hsn-summary" element={<HsnSummaryPage />} />
              <Route path="/reports/item-profit" element={<ItemProfitPage />} />
              <Route path="/reports/cash-flow" element={<CashFlowPage />} />
              <Route path="/reports/expense-analysis" element={<ExpenseAnalysisPage />} />
              <Route path="/inventory/batches" element={<BatchesPage />} />
              <Route path="/inventory/adjustments/new" element={<AdjustmentFormPage />} />
              <Route path="/inventory/adjustments/:id" element={<AdjustmentViewPage />} />
              <Route path="/inventory/transfers/new" element={<TransferFormPage />} />
              <Route path="/inventory/transfers/:id" element={<TransferViewPage />} />
              <Route path="/inventory/bins/new" element={<BinFormPage />} />
              <Route path="/inventory/bins" element={<BinsPage />} />
              <Route path="/company/branches/new" element={<BranchFormPage />} />
              <Route path="/hr/holidays/new" element={<HolidayFormPage />} />
              <Route path="/hr/leaves/apply" element={<LeaveApplyPage />} />
              <Route path="/finance/cost-centres/new" element={<CostCentreFormPage />} />
              <Route path="/inventory/valuation" element={<ValuationPage />} />
              <Route path="/inventory/trace" element={<TracePage />} />
              <Route path="/qc" element={<QcQueuePage />} />
              <Route path="/qc/report" element={<QcReportPage />} />
              <Route path="/qc/forms/new" element={<QcFormEditorPage />} />
              <Route path="/qc/forms/:id" element={<QcFormEditorPage />} />
              <Route path="/qc/forms" element={<QcFormsPage />} />
              <Route path="/qc/:id" element={<QcInspectionPage />} />
              <Route path="/finance/cost-centres" element={<CostCentresPage />} />
              <Route path="/finance/reports/cost-centres" element={<CostCentrePlPage />} />
              <Route path="/finance/reports/branch-pl" element={<BranchPlPage />} />
              <Route path="/finance/budgets" element={<BudgetsPage />} />
              <Route path="/finance/budgets/new" element={<BudgetFormPage />} />
              <Route path="/finance/budgets/:id/edit" element={<BudgetFormPage />} />
              <Route path="/finance/budgets/:id" element={<BudgetReportPage />} />
              <Route path="/finance/tds-sections" element={<TdsSectionsPage />} />
              <Route path="/finance/tds-register" element={<TdsRegisterPage />} />
              <Route path="/finance/tcs-register" element={<TcsRegisterPage />} />
              <Route path="/settings/import" element={<ImportPage />} />
              <Route path="/settings/preferences" element={<PreferencesPage />} />
              <Route path="/account" element={<AccountPage />} />
              <Route path="/purchase/approvals" element={<ApprovalsPage />} />
              <Route path="/purchase/requests/new" element={<PrFormPage />} />
              <Route path="/purchase/requests/:id/edit" element={<PrFormPage />} />
              <Route path="/purchase/requests/:id/po" element={<DirectPoPage />} />
              <Route path="/purchase/requests/:id" element={<PrViewPage />} />
              <Route path="/purchase/requests" element={<PurchaseRequestsPage />} />
              <Route path="/purchase/rfqs/new" element={<RfqNewPage />} />
              <Route path="/purchase/rfqs/:id" element={<RfqViewPage />} />
              <Route path="/purchase/rfqs" element={<RfqListPage />} />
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
              <Route path="/gate" element={<GateHomePage />} />
              <Route path="/gate/in" element={<GateInPage />} />
              <Route path="/gate/entries/:id/edit" element={<GateInPage />} />
              <Route path="/gate/entries/:id/office" element={<OfficeMapPage />} />
              <Route path="/gate/entries/:id/slip" element={<WeighSlipPage />} />
              <Route path="/hr" element={<HrHomePage />} />
              <Route path="/hr/employees/new" element={<EmployeeFormPage />} />
              <Route path="/hr/employees/:id/edit" element={<EmployeeFormPage />} />
              <Route path="/hr/employees/:id" element={<EmployeeProfilePage />} />
              <Route path="/hr/employees" element={<EmployeesPage />} />
              <Route path="/hr/attendance/register" element={<AttendanceRegisterPage />} />
              <Route path="/hr/attendance" element={<AttendancePage />} />
              <Route path="/hr/leaves" element={<LeavesPage />} />
              <Route path="/hr/holidays" element={<HolidaysPage />} />
              <Route path="/hr/payroll/:id/payslip/:employeeId" element={<PayslipPage />} />
              <Route path="/hr/payroll/:id" element={<PayrollRunPage />} />
              <Route path="/hr/payroll" element={<PayrollRunsPage />} />
              <Route path="/hr/reports" element={<HrReportsPage />} />
              <Route path="/weighment" element={<WeighmentHomePage />} />
              <Route path="/weighment/first" element={<FirstWeightPage />} />
              <Route path="/weighment/second" element={<SecondWeightPage />} />
              <Route path="/weighment/reports" element={<WeighmentReportsPage />} />
              <Route path="/weighment/slip/:id" element={<WeighSlipPage />} />
              <Route path="/gate/office" element={<OfficeDeskPage />} />
              <Route path="/gate/weighbridge" element={<Navigate to="/weighment" replace />} />
              <Route path="/gate/entries/:id" element={<GateEntryPage />} />
              <Route path="/gate/entries" element={<GateRegisterPage />} />
              <Route path="/finance" element={<FinanceHomePage />} />
              <Route path="/finance/accounts/new" element={<AccountFormPage />} />
              <Route path="/finance/accounts/:id/edit" element={<AccountFormPage />} />
              <Route path="/finance/accounts" element={<AccountsPage />} />
              <Route path="/finance/journals/new" element={<JournalFormPage />} />
              <Route path="/finance/journals/:id" element={<JournalViewPage />} />
              <Route path="/finance/journals" element={<JournalsPage />} />
              <Route path="/finance/expenses/new" element={<ExpenseFormPage />} />
              <Route path="/finance/expenses" element={<ExpensesPage />} />
              <Route path="/finance/ledger" element={<LedgerPage />} />
              <Route path="/finance/cash-bank" element={<CashBankBookPage />} />
              <Route path="/finance/party-ledger" element={<PartyLedgerPage />} />
              <Route path="/finance/day-book" element={<DayBookPage />} />
              <Route path="/finance/trial-balance" element={<TrialBalancePage />} />
              <Route path="/finance/profit-loss" element={<ProfitLossPage />} />
              <Route path="/finance/balance-sheet" element={<BalanceSheetPage />} />
              <Route path="/finance/aging/:kind" element={<AgingPage />} />
              <Route path="/finance/gst-summary" element={<GstSummaryPage />} />
              <Route path="/finance/bank-reconciliation" element={<BankReconciliationPage />} />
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
    </FeedbackProvider>
  </React.StrictMode>
);
