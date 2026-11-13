import DocumentPage from "../shared/DocumentPage.jsx";
import DocumentFormPage from "../shared/DocumentFormPage.jsx";
import DocumentHistoryPage from "../shared/DocumentHistoryPage.jsx";
import PartyPage from "../shared/PartyPage.jsx";
import PartyFormPage from "../shared/PartyFormPage.jsx";
import PartyHistoryPage from "../shared/PartyHistoryPage.jsx";

export const SuppliersPage = () => <PartyPage kind="supplier" />;
export const NewSupplierPage = () => <PartyFormPage kind="supplier" />;
export const SupplierHistoryPage = () => <PartyHistoryPage kind="supplier" />;
export const CustomersPage = () => <PartyPage kind="customer" />;
export const NewCustomerPage = () => <PartyFormPage kind="customer" />;
export const CustomerHistoryPage = () => <PartyHistoryPage kind="customer" />;

function docs(title, subtitle, path, extras) {
  return {
    List: () => <DocumentPage title={title} subtitle={subtitle} path={path} createPath={`${path}/new`} historyBase={path} />,
    New: () => <DocumentFormPage title={title} path={path} listPath={path} {...extras} />,
    History: () => <DocumentHistoryPage title={title} path={path} listPath={path} />,
  };
}

const po = docs("Purchase orders", "Supplier commitments. Confirm does not move stock.", "/purchase/orders", { partyType: "supplier", warehouse: true });
const grn = docs("Goods receipt notes", "Confirming a GRN increases warehouse stock.", "/purchase/grns", { partyType: "supplier", warehouse: true, grn: true });
const pinv = docs("Purchase invoices", "Vendor bills with CGST/SGST or IGST.", "/purchase/invoices", { partyType: "supplier", warehouse: true });
const pret = docs("Purchase returns", "Confirm reduces stock and payable.", "/purchase/returns", { partyType: "supplier", warehouse: true });
const pay = docs("Supplier payments", "UPI, bank, cash, cheque and card.", "/purchase/payments", { partyType: "supplier", payment: true });
const qt = docs("Quotations", "Offers to customers. No stock movement.", "/sales/quotations", { partyType: "customer", skipWarehouse: true });
const so = docs("Sales orders", "Confirmed demand. Stock is reserved only at invoice.", "/sales/orders", { partyType: "customer", warehouse: true });
const sinv = docs("Sales invoices", "Confirm posts stock-out and GST split.", "/sales/invoices", { partyType: "customer", warehouse: true });
const sret = docs("Sales returns", "Confirm brings stock back in.", "/sales/returns", { partyType: "customer", warehouse: true });
const rec = docs("Customer receipts", "UPI, NEFT/RTGS, cash, cheque and card.", "/sales/payments", { partyType: "customer", payment: true });

export const PurchaseOrdersPage = po.List;
export const NewPurchaseOrderPage = po.New;
export const PurchaseOrderHistoryPage = po.History;
export const GrnPage = grn.List;
export const NewGrnPage = grn.New;
export const GrnHistoryPage = grn.History;
export const PurchaseInvoicesPage = pinv.List;
export const NewPurchaseInvoicePage = pinv.New;
export const PurchaseInvoiceHistoryPage = pinv.History;
export const PurchaseReturnsPage = pret.List;
export const NewPurchaseReturnPage = pret.New;
export const PurchaseReturnHistoryPage = pret.History;
export const SupplierPaymentsPage = pay.List;
export const NewSupplierPaymentPage = pay.New;
export const SupplierPaymentHistoryPage = pay.History;
export const QuotationsPage = qt.List;
export const NewQuotationPage = qt.New;
export const QuotationHistoryPage = qt.History;
export const SalesOrdersPage = so.List;
export const NewSalesOrderPage = so.New;
export const SalesOrderHistoryPage = so.History;
export const SalesInvoicesPage = sinv.List;
export const NewSalesInvoicePage = sinv.New;
export const SalesInvoiceHistoryPage = sinv.History;
export const SalesReturnsPage = sret.List;
export const NewSalesReturnPage = sret.New;
export const SalesReturnHistoryPage = sret.History;
export const CustomerReceiptsPage = rec.List;
export const NewCustomerReceiptPage = rec.New;
export const CustomerReceiptHistoryPage = rec.History;
