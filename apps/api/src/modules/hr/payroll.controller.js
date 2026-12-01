import { z } from "zod";
import { ATTENDANCE_CODES, PAYROLL_RULES as R } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { postJournal, resolvePaymentAccount, reverseEntry, systemAccounts } from "../../lib/accounting.js";
import { MONTHS, daysInMonth, employed, fyRange, holidaySet, isWeeklyOff, leaveBalances, monthEnd, monthStart, r2, ymd } from "./hr.common.js";
import { attendanceRegister } from "./hr.controller.js";

const TX = { timeout: 60000, maxWait: 10000 };
const label = (run) => `${MONTHS[run.month - 1]} ${run.year}`;

/**
 * Pay for one employee for one month, from attendance.
 * Unmarked working days count as present (reported as `unmarkedDays` so HR can check them).
 */
function computeLine(emp, year, month, att, leavePaid, hol, manual = {}) {
  const n = daysInMonth(year, month);
  let paid = 0, present = 0, leave = 0, lop = 0, unmarked = 0, ot = 0, notEmployed = 0;
  for (let d = 1; d <= n; d++) {
    const date = new Date(Date.UTC(year, month - 1, d));
    if (!employed(emp, date)) { notEmployed++; continue; }
    const rec = att.get(ymd(date));
    let s = rec?.status || (hol.has(ymd(date)) ? "H" : isWeeklyOff(emp, date) ? "WO" : null);
    if (!s) { unmarked++; s = "P"; }
    if (rec) ot += Number(rec.otHours);
    if (s === "L" || s === "HL") {
      const isPaid = rec?.leaveId ? leavePaid.get(rec.leaveId) !== false : true;
      const share = s === "HL" ? 0.5 : 1;
      if (isPaid) { paid += 1; leave += share; present += 1 - share; }
      else { paid += 1 - share; present += 1 - share; lop += share; }
      continue;
    }
    const share = ATTENDANCE_CODES[s]?.paid ?? 1;
    paid += share;
    lop += 1 - share;
    if (s === "P" || s === "OD") present += 1;
    if (s === "HD") present += 0.5;
  }
  const factor = paid / n;
  const earn = (v) => r2(Number(v) * factor);
  const fullGross = Number(emp.basic) + Number(emp.hra) + Number(emp.conveyance) + Number(emp.special) + Number(emp.otherAllowance);
  const line = {
    daysInMonth: n,
    paidDays: r2(paid),
    lopDays: r2(lop),
    presentDays: r2(present),
    leaveDays: r2(leave),
    unmarkedDays: unmarked,
    otHours: r2(ot),
    basic: earn(emp.basic),
    hra: earn(emp.hra),
    conveyance: earn(emp.conveyance),
    special: earn(emp.special),
    otherAllowance: earn(emp.otherAllowance),
    overtime: r2(ot * (fullGross / (n * R.HOURS_PER_DAY)) * R.OT_MULTIPLIER),
    bonus: Number(manual.bonus || 0),
    tds: manual.tds != null ? Number(manual.tds) : Number(emp.tdsMonthly),
    advance: Number(manual.advance || 0),
    otherDeduction: Number(manual.otherDeduction || 0),
    remarks: manual.remarks ?? null,
  };
  return finishLine(line, emp, fullGross);
}

/** Statutory deductions and totals from earned amounts (used after manual edits too). */
function finishLine(line, emp, fullGross) {
  const gross = r2(line.basic + line.hra + line.conveyance + line.special + line.otherAllowance + line.overtime + line.bonus);
  const pfWages = emp.pfApplicable ? Math.min(line.basic, R.PF_WAGE_CEILING) : 0;
  const pfEmployee = Math.round((pfWages * R.PF_RATE) / 100);
  const pfEmployer = pfEmployee;
  const esiCovered = emp.esiApplicable && fullGross <= R.ESI_GROSS_LIMIT && gross > 0;
  const esiEmployee = esiCovered ? Math.ceil((gross * R.ESI_EMPLOYEE_RATE) / 100) : 0;
  const esiEmployer = esiCovered ? Math.ceil((gross * R.ESI_EMPLOYER_RATE) / 100) : 0;
  const pt = line.paidDays > 0 ? Number(emp.ptAmount) : 0;
  const totalDeductions = r2(pfEmployee + esiEmployee + pt + line.tds + line.advance + line.otherDeduction);
  return { ...line, gross, pfWages, pfEmployee, pfEmployer, esiEmployee, esiEmployer, pt, totalDeductions, net: r2(gross - totalDeductions) };
}

async function eligibleEmployees(companyId, year, month) {
  const from = monthStart(year, month);
  const to = monthEnd(year, month);
  return prisma.employee.findMany({
    where: { companyId, joinDate: { lte: to }, OR: [{ leaveDate: null }, { leaveDate: { gte: from } }] },
    orderBy: { name: "asc" },
  });
}

async function buildLines(companyId, year, month, keep = new Map()) {
  const from = monthStart(year, month);
  const to = monthEnd(year, month);
  const [emps, att, hol] = await Promise.all([
    eligibleEmployees(companyId, year, month),
    prisma.attendance.findMany({ where: { companyId, date: { gte: from, lte: to } } }),
    holidaySet(companyId, from, to),
  ]);
  const leaveIds = [...new Set(att.map((a) => a.leaveId).filter(Boolean))];
  const leaves = leaveIds.length
    ? await prisma.leaveRequest.findMany({ where: { id: { in: leaveIds } }, include: { leaveType: true } })
    : [];
  const leavePaid = new Map(leaves.map((l) => [l.id, l.leaveType.paid]));
  const byEmp = new Map();
  for (const a of att) {
    if (!byEmp.has(a.employeeId)) byEmp.set(a.employeeId, new Map());
    byEmp.get(a.employeeId).set(ymd(a.date), a);
  }
  return emps
    .filter((e) => e.status === "ACTIVE" || e.leaveDate)
    .map((e) => ({ employeeId: e.id, ...computeLine(e, year, month, byEmp.get(e.id) || new Map(), leavePaid, hol, keep.get(e.id)) }));
}

function totals(lines) {
  const sum = (k) => r2(lines.reduce((s, l) => s + Number(l[k]), 0));
  return {
    gross: sum("gross"),
    deductions: sum("totalDeductions"),
    net: sum("net"),
    employerCost: r2(sum("gross") + sum("pfEmployer") + sum("esiEmployer")),
  };
}

const lineFields = (l) => {
  const { employeeId, ...rest } = l;
  return rest;
};

export function payrollRoutes(router) {
  const scoped = [requireAuth, companyScope];
  const view = requirePermission("hr.view");
  const manage = requirePermission("payroll.manage");
  const runInclude = { lines: { include: { employee: { select: { id: true, code: true, name: true, department: true, designation: true, uan: true, esicNo: true, bankAccount: true, ifsc: true, paymentMode: true } } }, orderBy: { employee: { name: "asc" } } } };

  async function loadRun(req, include = runInclude) {
    const run = await prisma.payrollRun.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include });
    if (!run) throw new AppError(404, "NOT_FOUND", "Payroll run not found");
    return run;
  }

  router.get("/hr/payroll", ...scoped, view, asyncHandler(async (req, res) => {
    const data = await prisma.payrollRun.findMany({
      where: { companyId: req.companyId },
      include: { _count: { select: { lines: true } } },
      orderBy: [{ year: "desc" }, { month: "desc" }],
    });
    res.json({ data });
  }));

  router.get("/hr/payroll/:id", ...scoped, view, asyncHandler(async (req, res) => {
    res.json({ data: await loadRun(req) });
  }));

  router.post("/hr/payroll", ...scoped, manage, asyncHandler(async (req, res) => {
    const { year, month } = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) }).parse(req.body);
    const now = new Date();
    if (year * 12 + month > now.getFullYear() * 12 + now.getMonth() + 1) throw new AppError(400, "INVALID", "Payroll cannot be run for a future month");
    const exists = await prisma.payrollRun.findUnique({ where: { companyId_year_month: { companyId: req.companyId, year, month } } });
    if (exists) throw new AppError(409, "DUPLICATE", `Payroll for ${MONTHS[month - 1]} ${year} already exists`);
    const lines = await buildLines(req.companyId, year, month);
    if (!lines.length) throw new AppError(400, "INVALID", "No employees on the rolls in this month");
    const run = await prisma.payrollRun.create({
      data: { companyId: req.companyId, year, month, ...totals(lines), lines: { create: lines } },
    });
    res.status(201).json({ data: run });
  }));

  router.post("/hr/payroll/:id/recalculate", ...scoped, manage, asyncHandler(async (req, res) => {
    const run = await loadRun(req, { lines: true });
    if (run.status !== "DRAFT") throw new AppError(400, "INVALID", "Only draft payroll can be recalculated");
    // Keep what HR typed by hand; refresh everything that comes from attendance and salary.
    const keep = new Map(run.lines.map((l) => [l.employeeId, { bonus: l.bonus, tds: l.tds, advance: l.advance, otherDeduction: l.otherDeduction, remarks: l.remarks }]));
    const lines = await buildLines(req.companyId, run.year, run.month, keep);
    await prisma.$transaction(async (tx) => {
      await tx.payrollLine.deleteMany({ where: { runId: run.id } });
      await tx.payrollLine.createMany({ data: lines.map((l) => ({ ...l, runId: run.id })) });
      await tx.payrollRun.update({ where: { id: run.id }, data: totals(lines) });
    }, TX);
    res.json({ data: await loadRun(req) });
  }));

  router.put("/hr/payroll/:id/lines/:lineId", ...scoped, manage, asyncHandler(async (req, res) => {
    const amt = z.number().min(0).max(10000000);
    const body = z.object({ bonus: amt.optional(), tds: amt.optional(), advance: amt.optional(), otherDeduction: amt.optional(), remarks: z.string().max(300).optional().nullable() }).parse(req.body);
    const run = await loadRun(req, { lines: true });
    if (run.status !== "DRAFT") throw new AppError(400, "INVALID", "Payroll is locked — reopen it to edit");
    const line = run.lines.find((l) => l.id === req.params.lineId);
    if (!line) throw new AppError(404, "NOT_FOUND", "Payroll line not found");
    const emp = await prisma.employee.findUnique({ where: { id: line.employeeId } });
    const num = (k) => Number(body[k] ?? line[k]);
    const base = {
      paidDays: Number(line.paidDays), basic: Number(line.basic), hra: Number(line.hra), conveyance: Number(line.conveyance),
      special: Number(line.special), otherAllowance: Number(line.otherAllowance), overtime: Number(line.overtime),
      bonus: num("bonus"), tds: num("tds"), advance: num("advance"), otherDeduction: num("otherDeduction"),
    };
    const fullGross = Number(emp.basic) + Number(emp.hra) + Number(emp.conveyance) + Number(emp.special) + Number(emp.otherAllowance);
    const f = finishLine(base, emp, fullGross);
    await prisma.$transaction(async (tx) => {
      await tx.payrollLine.update({
        where: { id: line.id },
        data: {
          bonus: f.bonus, tds: f.tds, advance: f.advance, otherDeduction: f.otherDeduction, remarks: body.remarks ?? line.remarks,
          gross: f.gross, pfWages: f.pfWages, pfEmployee: f.pfEmployee, pfEmployer: f.pfEmployer, esiEmployee: f.esiEmployee,
          esiEmployer: f.esiEmployer, pt: f.pt, totalDeductions: f.totalDeductions, net: f.net,
        },
      });
      const all = await tx.payrollLine.findMany({ where: { runId: run.id } });
      await tx.payrollRun.update({ where: { id: run.id }, data: totals(all) });
    }, TX);
    res.json({ data: await loadRun(req) });
  }));

  router.delete("/hr/payroll/:id", ...scoped, manage, asyncHandler(async (req, res) => {
    const run = await loadRun(req, {});
    if (run.status !== "DRAFT") throw new AppError(400, "INVALID", "Only draft payroll can be deleted");
    await prisma.payrollRun.delete({ where: { id: run.id } });
    res.json({ data: { deleted: true } });
  }));

  /** Locks attendance for the month and posts the salary journal. */
  router.post("/hr/payroll/:id/finalize", ...scoped, manage, asyncHandler(async (req, res) => {
    const run = await loadRun(req, { lines: { include: { employee: true } } });
    if (run.status !== "DRAFT") throw new AppError(400, "INVALID", `Payroll is already ${run.status.toLowerCase()}`);
    const negative = run.lines.filter((l) => Number(l.net) < 0);
    if (negative.length) throw new AppError(400, "INVALID", `Net pay is negative for ${negative.map((l) => l.employee.name).join(", ")} — reduce deductions first`);
    const sum = (k) => r2(run.lines.reduce((s, l) => s + Number(l[k]), 0));
    await prisma.$transaction(async (tx) => {
      const moved = await tx.payrollRun.updateMany({ where: { id: run.id, status: "DRAFT" }, data: { status: "FINALIZED", finalizedAt: new Date() } });
      if (!moved.count) throw new AppError(409, "CONFLICT", "Payroll was updated by someone else. Reload and try again.");
      const a = await systemAccounts(tx, req.companyId);
      const entry = await postJournal(tx, {
        companyId: req.companyId,
        date: monthEnd(run.year, run.month),
        voucherType: "JOURNAL",
        refType: "PAYROLL",
        refId: run.id,
        refNumber: `Payroll ${label(run)}`,
        narration: `Salary for ${label(run)} — ${run.lines.length} employee(s)`,
        createdById: req.user.id,
        lines: [
          { accountId: a.SALARIES, debit: sum("gross") },
          { accountId: a.EMPLOYER_CONTRIB, debit: r2(sum("pfEmployer") + sum("esiEmployer")) },
          { accountId: a.SALARY_PAYABLE, credit: sum("net") },
          { accountId: a.PF_PAYABLE, credit: r2(sum("pfEmployee") + sum("pfEmployer")) },
          { accountId: a.ESI_PAYABLE, credit: r2(sum("esiEmployee") + sum("esiEmployer")) },
          { accountId: a.PT_PAYABLE, credit: sum("pt") },
          { accountId: a.TDS_PAYABLE, credit: sum("tds") },
          { accountId: a.STAFF_ADVANCE, credit: sum("advance") },
          { accountId: a.OTHER_INCOME, credit: sum("otherDeduction") },
        ],
      });
      await tx.payrollRun.update({ where: { id: run.id }, data: { journalId: entry.id } });
    }, TX);
    res.json({ data: await loadRun(req) });
  }));

  /** Pays net salaries from a bank/cash account. */
  router.post("/hr/payroll/:id/pay", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), accountId: z.string().uuid().optional().nullable() }).parse(req.body);
    const run = await loadRun(req, {});
    if (run.status !== "FINALIZED") throw new AppError(400, "INVALID", run.status === "PAID" ? "Salaries are already paid" : "Finalise the payroll before paying");
    if (new Date(body.date) < monthStart(run.year, run.month)) throw new AppError(400, "INVALID", "Payment date is before the payroll month");
    await prisma.$transaction(async (tx) => {
      const moved = await tx.payrollRun.updateMany({ where: { id: run.id, status: "FINALIZED" }, data: { status: "PAID", paidAt: new Date(body.date) } });
      if (!moved.count) throw new AppError(409, "CONFLICT", "Payroll was updated by someone else. Reload and try again.");
      const a = await systemAccounts(tx, req.companyId);
      const bank = await resolvePaymentAccount(tx, req.companyId, body.accountId, "BANK");
      const entry = await postJournal(tx, {
        companyId: req.companyId,
        date: body.date,
        voucherType: "PAYMENT",
        refType: "PAYROLL_PAYMENT",
        refId: run.id,
        refNumber: `Payroll ${label(run)}`,
        narration: `Salary paid for ${label(run)}`,
        createdById: req.user.id,
        lines: [{ accountId: a.SALARY_PAYABLE, debit: Number(run.net) }, { accountId: bank, credit: Number(run.net) }],
      });
      await tx.payrollRun.update({ where: { id: run.id }, data: { paymentJournalId: entry.id } });
    }, TX);
    res.json({ data: await loadRun(req) });
  }));

  /** One step back: PAID → FINALIZED (reverses the payment), FINALIZED → DRAFT (reverses the salary journal). */
  router.post("/hr/payroll/:id/reopen", ...scoped, manage, asyncHandler(async (req, res) => {
    const run = await loadRun(req, {});
    if (run.status === "DRAFT") throw new AppError(400, "INVALID", "Payroll is already a draft");
    await prisma.$transaction(async (tx) => {
      if (run.status === "PAID") {
        const moved = await tx.payrollRun.updateMany({ where: { id: run.id, status: "PAID" }, data: { status: "FINALIZED", paidAt: null, paymentJournalId: null } });
        if (!moved.count) throw new AppError(409, "CONFLICT", "Payroll was updated by someone else.");
        if (run.paymentJournalId) await reverseEntry(tx, { id: run.paymentJournalId }, { narration: `Salary payment for ${label(run)} undone`, createdById: req.user.id });
      } else {
        const moved = await tx.payrollRun.updateMany({ where: { id: run.id, status: "FINALIZED" }, data: { status: "DRAFT", finalizedAt: null, journalId: null } });
        if (!moved.count) throw new AppError(409, "CONFLICT", "Payroll was updated by someone else.");
        if (run.journalId) await reverseEntry(tx, { id: run.journalId }, { narration: `Payroll ${label(run)} reopened`, createdById: req.user.id });
      }
    }, TX);
    res.json({ data: await loadRun(req) });
  }));

  router.get("/hr/payroll/:id/payslip/:employeeId", ...scoped, view, asyncHandler(async (req, res) => {
    const run = await loadRun(req, {});
    const line = await prisma.payrollLine.findUnique({ where: { runId_employeeId: { runId: run.id, employeeId: req.params.employeeId } }, include: { employee: true } });
    if (!line) throw new AppError(404, "NOT_FOUND", "Payslip not found");
    const company = await prisma.company.findUnique({ where: { id: req.companyId } });
    const balances = await leaveBalances(req.companyId, line.employeeId, fyRange(monthEnd(run.year, run.month)));
    res.json({ data: { run, line, company, balances } });
  }));

  // ---------------------------------------------------------------- Reports

  router.get("/hr/reports/attendance", ...scoped, view, asyncHandler(async (req, res) => {
    const { year, month } = z.object({ year: z.coerce.number().int(), month: z.coerce.number().int().min(1).max(12) }).parse(req.query);
    res.json({ data: await attendanceRegister(req.companyId, year, month) });
  }));

  /** PF (ECR-style), ESI and PT statements from a payroll run. */
  router.get("/hr/reports/statutory", ...scoped, view, asyncHandler(async (req, res) => {
    const { year, month } = z.object({ year: z.coerce.number().int(), month: z.coerce.number().int().min(1).max(12) }).parse(req.query);
    const run = await prisma.payrollRun.findUnique({
      where: { companyId_year_month: { companyId: req.companyId, year, month } },
      include: { lines: { include: { employee: true }, orderBy: { employee: { name: "asc" } } } },
    });
    if (!run) return res.json({ data: null });
    const pf = run.lines.filter((l) => Number(l.pfEmployee) > 0).map((l) => {
      const epsWages = Number(l.pfWages);
      const eps = Math.round(epsWages * 0.0833);
      return {
        employeeId: l.employeeId, uan: l.employee.uan, name: l.employee.name, grossWages: Number(l.gross), epfWages: Number(l.pfWages), epsWages,
        employeeShare: Number(l.pfEmployee), epsShare: eps, epfEmployerShare: r2(Number(l.pfEmployer) - eps), ncpDays: Number(l.lopDays),
      };
    });
    const esi = run.lines.filter((l) => Number(l.esiEmployee) > 0).map((l) => ({
      employeeId: l.employeeId, esicNo: l.employee.esicNo, name: l.employee.name, days: Number(l.paidDays), wages: Number(l.gross),
      employeeShare: Number(l.esiEmployee), employerShare: Number(l.esiEmployer),
    }));
    const pt = run.lines.filter((l) => Number(l.pt) > 0).map((l) => ({ employeeId: l.employeeId, name: l.employee.name, gross: Number(l.gross), pt: Number(l.pt) }));
    const tds = run.lines.filter((l) => Number(l.tds) > 0).map((l) => ({ employeeId: l.employeeId, name: l.employee.name, pan: l.employee.pan, gross: Number(l.gross), tds: Number(l.tds) }));
    const s = (rows, k) => r2(rows.reduce((t, r) => t + r[k], 0));
    res.json({
      data: {
        run: { id: run.id, year, month, status: run.status },
        pf, esi, pt, tds,
        totals: {
          pfEmployee: s(pf, "employeeShare"), eps: s(pf, "epsShare"), epfEmployer: s(pf, "epfEmployerShare"),
          pfTotal: r2(s(pf, "employeeShare") + s(pf, "epsShare") + s(pf, "epfEmployerShare")),
          esiEmployee: s(esi, "employeeShare"), esiEmployer: s(esi, "employerShare"), esiTotal: r2(s(esi, "employeeShare") + s(esi, "employerShare")),
          pt: s(pt, "pt"), tds: s(tds, "tds"),
        },
      },
    });
  }));

  router.get("/hr/reports/leave-balances", ...scoped, view, asyncHandler(async (req, res) => {
    const emps = await prisma.employee.findMany({ where: { companyId: req.companyId, status: "ACTIVE" }, orderBy: { name: "asc" } });
    const fy = fyRange();
    const rows = [];
    for (const e of emps) rows.push({ employeeId: e.id, code: e.code, name: e.name, department: e.department, balances: await leaveBalances(req.companyId, e.id, fy) });
    res.json({ data: { fy: fy.code, rows } });
  }));

  router.get("/hr/reports/headcount", ...scoped, view, asyncHandler(async (req, res) => {
    const all = await prisma.employee.findMany({ where: { companyId: req.companyId } });
    const active = all.filter((e) => e.status === "ACTIVE");
    const group = (key) => Object.entries(active.reduce((m, e) => ({ ...m, [e[key] || "Unassigned"]: (m[e[key] || "Unassigned"] || 0) + 1 }), {}))
      .map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    const months = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const y = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const yy = y.getFullYear();
      const mm = y.getMonth();
      const inMonth = (d) => d && new Date(d).getUTCFullYear() === yy && new Date(d).getUTCMonth() === mm;
      months.push({ label: `${MONTHS[mm]} ${String(yy).slice(-2)}`, joined: all.filter((e) => inMonth(e.joinDate)).length, left: all.filter((e) => inMonth(e.leaveDate)).length });
    }
    res.json({
      data: {
        active: active.length,
        exited: all.length - active.length,
        byDepartment: group("department"),
        byDesignation: group("designation"),
        byType: group("employmentType"),
        months,
      },
    });
  }));
}
