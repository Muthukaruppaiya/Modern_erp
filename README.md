# Modern_erp

Indian Market ERP (Phase 1)

Modular ERP for Indian SMBs: multi-company, GST-ready documents (CGST/SGST/IGST), inventory, purchase and sales.

GST filing, e-invoice and government portal integration are **not** implemented.

## Stack

- Web: React + Vite + Tailwind
- API: Node.js + Express + Prisma
- DB: PostgreSQL

## Local setup

This machine already has PostgreSQL 17 on port **5432**. The app uses:

- database: `indian_erp` (see `.env` locally; do not commit secrets)

1. `npm install`
2. Create DB + role (once): `npm run db:setup`
3. Apply schema: `cd apps/api` then `npx prisma migrate dev`
4. `npm run dev:api` (from repo root)
5. `npm run dev:web`

API: http://localhost:4000/health  
Web: http://localhost:5173

Register the first company at `/register`. Financial year is April–March.

Amounts are INR. Dates in the UI are DD-MM-YYYY.

## Finance module

Double-entry accounting at `/finance`. Every voucher must balance (total debit = total credit).

- **Chart of accounts**: a default Indian chart (Tally-style groups) is created for each company. Accounts marked ⚙ are system accounts used by automatic postings.
- **Automatic postings** when a document is confirmed:
  - Sales invoice: Dr Debtors / Cr Sales, Output CGST/SGST/IGST
  - Sales return: reverse of the sales invoice entry
  - Purchase invoice: Dr Purchases, Input GST / Cr Creditors
  - Purchase return: reverse of the purchase invoice entry
  - Customer receipt: Dr Cash/Bank / Cr Debtors
  - Supplier payment: Dr Creditors / Cr Cash/Bank
  - Cancelling a document posts a reversing entry.
- **Vouchers**: journal, contra, payment, receipt, opening balance and expense (with GST input credit). A manual voucher is undone with a reversing entry, never deleted.
- **Books**: general ledger, party ledger, cash & bank book, day book.
- **Reports**: trial balance, profit & loss (trading + P&L), balance sheet, receivable/payable aging, GST summary (GSTR-3B style, with ITC set-off), bank reconciliation.
- **Inventory valuation**: periodic method. GRNs do not post to the ledger. Closing stock (quantity × purchase price) appears in the P&L and the balance sheet.
- **Existing data**: documents confirmed before the module existed can be posted with **Finance → Post missing entries**.
- Permissions: `finance.view`, `finance.manage`.

## Gate module

Security-desk log at `/gate` for every vehicle and visitor.

- **Purposes**: purchase material in, sales dispatch, sales return, purchase return, job work, service/contractor, visitor, employee, other.
- **Gate in**: records the vehicle (number is normalised, e.g. `tn 01-ab 1234` → `TN01AB1234`), driver, transporter, visitor ID, party, e-way bill, LR and seal numbers, material and weight in. It can be linked to a PO, GRN, invoice, order or return. A returning vehicle's driver details are filled in from its last visit.
- **Rules**: the same vehicle can't be gated in twice while it is still inside. Gate-out time can't be before gate-in time. Entries can only be edited while the vehicle is inside, and cancelling needs a reason.
- **Gate out**: records weight out (net weight is calculated), seal, e-way bill and LR numbers. A dispatch document can be linked at this point.
- **Gate home**: live "inside now" list with overstay flags (over 4 hours), today's in/out counts and average time inside.
- **Register**: filter by date, purpose and status, search, and export to CSV. Each entry has a printable gate pass.
- Permissions: `gate.view`, `gate.manage` (included in the Staff role, for security guards).

### Office & weighbridge workflow (purchase receipt / sales dispatch)

1. **Gate in**: the guard records only the vehicle, the driver and the purpose.
2. **Office desk** (`/gate/office`): maps the supplier/customer, the PO/SO (or adds items by hand) and the warehouse, then chooses one of:
   - **Weighment required**: one item is marked "weighed" and must use a weight unit (KG/QTL/MT…). Counted items keep the quantity the office entered.
   - **No weighment**: after unloading/loading, the office enters the actual quantities. This creates a draft GRN (purchase) or a draft sales invoice (sales).
3. **Weighment module** (`/weighment`, its own menu): **First weight** (`/weighment/first`), **Second weight** (`/weighment/second`), **Reports** (`/weighment/reports`: register plus material-, party-, vehicle- and day-wise totals, CSV export).
   - Purchase: 1st weight = loaded (gross); unload; 2nd weight = empty (tare).
   - Sales: 1st weight = empty (tare); load; 2nd weight = loaded (gross).
   - Net = gross − tare − deduction, converted to the item's unit. This auto-creates a draft GRN or sales invoice linked to the PO/SO. The weighment slip prints from `/weighment/slip/:id`.
4. **Gate out** is blocked until the vehicle is "Ready for gate out". The office can **Release without document** (with a reason) for rejected loads.

Permissions: `gate.office` (office mapping), `weighbridge.view` (weighment screens and reports) and `weighbridge.manage` (taking weights). The Staff role gets both weighbridge permissions.

## HR & Payroll

Menu: **HR & Payroll** (`/hr`). Permissions: `hr.view`, `hr.manage` (employees, attendance, leave), `payroll.manage`.

- **Employees**: personal, job, statutory (PAN, last 4 digits of Aadhaar, UAN, ESIC), bank and salary-structure details. Codes are auto-numbered `EMP-0001`. Exit and rejoin are supported.
- **Attendance**: daily sheet for everyone, with codes P/A/HD/OD/WO/H, in/out times and OT hours. Weekly offs and holidays are pre-filled. Future dates are blocked.
- **Monthly register**: one grid per month with a CSV export.
- **Leave**:
  - Default types: CL 12, SL 12, EL 15 and LOP (unpaid). Each type has a yearly quota and a paid/unpaid flag.
  - Balances run per financial year (April–March).
  - Weekly offs and holidays inside a leave are not counted.
  - Half-day leave is supported. Overlapping requests are rejected.
  - Approval checks the balance, and approved leave is written into attendance.
- **Holidays**: a yearly calendar.
- **Payroll** (monthly):
  - **Paid days** come from attendance. Unmarked working days are paid as present and flagged on the run.
  - **Earnings:** each component is pro-rated by paid days ÷ days in month. Overtime is paid at 2× the hourly rate (8-hour day).
  - **PF:** 12% of basic, capped at ₹15,000. The employer pays a matching 12% (EPS 8.33% + EPF 3.67%).
  - **ESI:** 0.75% employee / 3.25% employer, when monthly gross is ₹21,000 or less.
  - **Other deductions:** PT and TDS per employee, plus bonus, advance recovery and other deductions edited on the run.
  - **Finalise:** locks attendance and leave for the month and posts the salary journal. The journal is Dr Salaries and Employer contribution / Cr Salary, PF, ESI, PT and TDS payable, Staff advances and Other income.
  - **Pay:** posts Dr Salary payable / Cr Bank.
  - **Reopen:** steps back one stage at a time, posting reversing entries.
- **Output**: printable payslips (net pay in words), a bank transfer CSV and a payroll register CSV.
- **Reports**:
  - attendance register
  - PF ECR-style CSV, ESI, PT and TDS (24Q) statements
  - leave balances
  - headcount with joiners and leavers
