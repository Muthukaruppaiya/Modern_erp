import { z } from "zod";
import { ATTENDANCE_CODES } from "@erp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextMasterNumber } from "../../lib/numbering.js";
import {
  assertMonthsOpen, dateOnly, todayStr, daysInMonth, eachDay, employed, ensureLeaveTypes, fyRange, holidaySet,
  isWeeklyOff, leaveBalances, leaveWorkingDays, monthEnd, monthStart, r2, toDate, ymd,
} from "./hr.common.js";

const TX = { timeout: 30000, maxWait: 10000 };
const opt = z.string().trim().max(300).optional().nullable();
const money = z.number().nonnegative().max(10000000);

const employeeSchema = z.object({
  code: opt,
  name: z.string().trim().min(2).max(120),
  gender: opt,
  dob: dateOnly.optional().nullable(),
  phone: opt,
  email: z.string().trim().email().optional().nullable().or(z.literal("")),
  address: z.string().trim().max(1000).optional().nullable(),
  department: opt,
  designation: opt,
  employmentType: z.enum(["Permanent", "Contract", "Probation", "Trainee", "Intern"]).optional(),
  joinDate: dateOnly,
  reportingToId: z.string().uuid().optional().nullable(),
  weeklyOff: z.string().regex(/^[0-6](,[0-6])*$|^$/, "Weekly off must be day numbers like 0 or 0,6").optional(),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Invalid PAN").optional().nullable().or(z.literal("")),
  aadhaarLast4: z.string().regex(/^\d{4}$/, "Enter the last 4 digits of Aadhaar").optional().nullable().or(z.literal("")),
  uan: z.string().regex(/^\d{12}$/, "UAN is 12 digits").optional().nullable().or(z.literal("")),
  esicNo: z.string().regex(/^\d{10,17}$/, "ESIC number is 10–17 digits").optional().nullable().or(z.literal("")),
  paymentMode: z.enum(["BANK", "CASH", "CHEQUE"]).optional(),
  bankName: opt,
  bankAccount: z.string().trim().regex(/^\d{6,20}$/, "Bank account number is 6–20 digits").optional().nullable().or(z.literal("")),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC").optional().nullable().or(z.literal("")),
  basic: money,
  hra: money.optional(),
  conveyance: money.optional(),
  special: money.optional(),
  otherAllowance: money.optional(),
  pfApplicable: z.boolean().optional(),
  esiApplicable: z.boolean().optional(),
  ptAmount: money.max(2500).optional(),
  tdsMonthly: money.optional(),
  emergencyContact: opt,
  notes: z.string().trim().max(2000).optional().nullable(),
});

function clean(body) {
  const out = {};
  for (const [k, v] of Object.entries(body)) out[k] = v === "" ? null : v;
  if (out.dob) out.dob = toDate(out.dob);
  if (out.joinDate) out.joinDate = toDate(out.joinDate);
  return out;
}

const monthlyGross = (e) => r2(Number(e.basic) + Number(e.hra) + Number(e.conveyance) + Number(e.special) + Number(e.otherAllowance));

export function hrRoutes(router) {
  const scoped = [requireAuth, companyScope];
  const view = requirePermission("hr.view");
  const manage = requirePermission("hr.manage");

  // ---------------------------------------------------------------- Dashboard

  router.get("/hr/summary", ...scoped, view, asyncHandler(async (req, res) => {
    const companyId = req.companyId;
    await ensureLeaveTypes(companyId);
    const today = toDate(todayStr());
    const [employees, att, pending, lastRun, holiday] = await Promise.all([
      prisma.employee.findMany({ where: { companyId, status: "ACTIVE" }, select: { id: true, name: true, code: true, department: true, dob: true, joinDate: true, weeklyOff: true, basic: true, hra: true, conveyance: true, special: true, otherAllowance: true } }),
      prisma.attendance.findMany({ where: { companyId, date: today } }),
      prisma.leaveRequest.count({ where: { companyId, status: "PENDING" } }),
      prisma.payrollRun.findFirst({ where: { companyId }, orderBy: [{ year: "desc" }, { month: "desc" }] }),
      prisma.holiday.findUnique({ where: { companyId_date: { companyId, date: today } } }),
    ]);
    const byStatus = {};
    for (const a of att) byStatus[a.status] = (byStatus[a.status] || 0) + 1;
    const marked = new Set(att.map((a) => a.employeeId));
    const expected = employees.filter((e) => !holiday && !isWeeklyOff(e, today));
    const m = today.getUTCMonth();
    const departments = {};
    for (const e of employees) departments[e.department || "Unassigned"] = (departments[e.department || "Unassigned"] || 0) + 1;
    res.json({
      data: {
        headcount: employees.length,
        monthlyCost: r2(employees.reduce((s, e) => s + monthlyGross(e), 0)),
        today: {
          date: today,
          holiday: holiday?.name || null,
          present: (byStatus.P || 0) + (byStatus.OD || 0) + (byStatus.HD || 0),
          absent: byStatus.A || 0,
          onLeave: (byStatus.L || 0) + (byStatus.HL || 0),
          unmarked: expected.filter((e) => !marked.has(e.id)).length,
        },
        pendingLeaves: pending,
        departments: Object.entries(departments).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
        birthdays: employees.filter((e) => e.dob && new Date(e.dob).getUTCMonth() === m).map((e) => ({ id: e.id, name: e.name, date: e.dob })),
        anniversaries: employees
          .filter((e) => new Date(e.joinDate).getUTCMonth() === m && new Date(e.joinDate).getUTCFullYear() < today.getUTCFullYear())
          .map((e) => ({ id: e.id, name: e.name, date: e.joinDate, years: today.getUTCFullYear() - new Date(e.joinDate).getUTCFullYear() })),
        lastRun,
      },
    });
  }));

  // ---------------------------------------------------------------- Employees

  router.get("/hr/employees", ...scoped, view, asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId };
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.department) where.department = String(req.query.department);
    const q = req.query.q ? String(req.query.q).trim() : "";
    if (q) {
      where.OR = ["name", "code", "phone", "designation", "department", "uan"].map((f) => ({ [f]: { contains: q, mode: "insensitive" } }));
    }
    const data = await prisma.employee.findMany({
      where,
      include: { reportingTo: { select: { id: true, name: true } } },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      take: 1000,
    });
    res.json({ data: data.map((e) => ({ ...e, monthlyGross: monthlyGross(e) })) });
  }));

  router.get("/hr/employees/:id", ...scoped, view, asyncHandler(async (req, res) => {
    await ensureLeaveTypes(req.companyId);
    const e = await prisma.employee.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { reportingTo: { select: { id: true, name: true } }, reportees: { select: { id: true, name: true, designation: true } } },
    });
    if (!e) throw new AppError(404, "NOT_FOUND", "Employee not found");
    const since = new Date(Date.now() - 45 * 86400000);
    const [attendance, leaves, payslips, balances] = await Promise.all([
      prisma.attendance.findMany({ where: { employeeId: e.id, date: { gte: since } }, orderBy: { date: "desc" } }),
      prisma.leaveRequest.findMany({ where: { employeeId: e.id }, include: { leaveType: true }, orderBy: { fromDate: "desc" }, take: 20 }),
      prisma.payrollLine.findMany({ where: { employeeId: e.id }, include: { run: true }, orderBy: [{ run: { year: "desc" } }, { run: { month: "desc" } }], take: 12 }),
      leaveBalances(req.companyId, e.id),
    ]);
    res.json({ data: { ...e, monthlyGross: monthlyGross(e), attendance, leaves, payslips, balances } });
  }));

  async function checkReporting(companyId, reportingToId, selfId) {
    if (!reportingToId) return;
    if (reportingToId === selfId) throw new AppError(400, "INVALID", "An employee cannot report to themselves");
    const m = await prisma.employee.findFirst({ where: { id: reportingToId, companyId } });
    if (!m) throw new AppError(400, "INVALID", "Reporting manager not found");
  }

  router.post("/hr/employees", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = clean(employeeSchema.parse(req.body));
    await checkReporting(req.companyId, body.reportingToId);
    const data = await prisma.$transaction(async (tx) => {
      const code = body.code?.trim() || (await nextMasterNumber(tx, { companyId: req.companyId, seriesKey: "EMPLOYEE" }));
      return tx.employee.create({ data: { ...body, code, companyId: req.companyId } });
    });
    res.status(201).json({ data });
  }));

  router.put("/hr/employees/:id", ...scoped, manage, asyncHandler(async (req, res) => {
    const existing = await prisma.employee.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Employee not found");
    const body = clean(employeeSchema.parse(req.body));
    await checkReporting(req.companyId, body.reportingToId, existing.id);
    if (!body.code) delete body.code;
    res.json({ data: await prisma.employee.update({ where: { id: existing.id }, data: body }) });
  }));

  router.post("/hr/employees/:id/exit", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = z.object({
      leaveDate: dateOnly,
      status: z.enum(["RESIGNED", "TERMINATED", "RETIRED", "ABSCONDED"]),
      reason: z.string().trim().max(1000).optional(),
    }).parse(req.body);
    const e = await prisma.employee.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!e) throw new AppError(404, "NOT_FOUND", "Employee not found");
    if (e.status !== "ACTIVE") throw new AppError(400, "INVALID", "Employee has already exited");
    const leaveDate = toDate(body.leaveDate);
    if (leaveDate < new Date(e.joinDate)) throw new AppError(400, "INVALID", "Last working day is before the joining date");
    const notes = [e.notes, `Exit (${body.status.toLowerCase()}) on ${body.leaveDate}${body.reason ? `: ${body.reason}` : ""}`].filter(Boolean).join("\n");
    res.json({ data: await prisma.employee.update({ where: { id: e.id }, data: { status: body.status, leaveDate, notes } }) });
  }));

  router.post("/hr/employees/:id/rejoin", ...scoped, manage, asyncHandler(async (req, res) => {
    const e = await prisma.employee.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!e) throw new AppError(404, "NOT_FOUND", "Employee not found");
    if (e.status === "ACTIVE") throw new AppError(400, "INVALID", "Employee is already active");
    res.json({ data: await prisma.employee.update({ where: { id: e.id }, data: { status: "ACTIVE", leaveDate: null } }) });
  }));

  // ---------------------------------------------------------------- Attendance

  /** Daily sheet: every employee on the rolls that day, with saved or suggested status. */
  router.get("/hr/attendance", ...scoped, view, asyncHandler(async (req, res) => {
    const date = toDate(dateOnly.parse(String(req.query.date || todayStr())));
    const [emps, rows, hol] = await Promise.all([
      prisma.employee.findMany({ where: { companyId: req.companyId, joinDate: { lte: date }, OR: [{ leaveDate: null }, { leaveDate: { gte: date } }] }, orderBy: { name: "asc" } }),
      prisma.attendance.findMany({ where: { companyId: req.companyId, date } }),
      holidaySet(req.companyId, date, date),
    ]);
    const byEmp = Object.fromEntries(rows.map((r) => [r.employeeId, r]));
    const run = await prisma.payrollRun.findUnique({ where: { companyId_year_month: { companyId: req.companyId, year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 } } });
    res.json({
      data: {
        date,
        holiday: hol.get(ymd(date)) || null,
        locked: Boolean(run && run.status !== "DRAFT"),
        rows: emps.map((e) => {
          const r = byEmp[e.id];
          const suggested = hol.has(ymd(date)) ? "H" : isWeeklyOff(e, date) ? "WO" : "P";
          return {
            employeeId: e.id, code: e.code, name: e.name, department: e.department, designation: e.designation,
            saved: Boolean(r), status: r?.status || suggested, inTime: r?.inTime || "", outTime: r?.outTime || "",
            otHours: r ? Number(r.otHours) : 0, remarks: r?.remarks || "", onLeave: Boolean(r?.leaveId),
          };
        }),
      },
    });
  }));

  router.post("/hr/attendance", ...scoped, manage, asyncHandler(async (req, res) => {
    const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM").optional().nullable().or(z.literal(""));
    const body = z.object({
      date: dateOnly,
      entries: z.array(z.object({
        employeeId: z.string().uuid(),
        status: z.enum(Object.keys(ATTENDANCE_CODES)),
        inTime: time,
        outTime: time,
        otHours: z.number().min(0).max(16).optional(),
        remarks: z.string().max(300).optional().nullable(),
      })).min(1),
    }).parse(req.body);
    const date = toDate(body.date);
    if (body.date > todayStr()) throw new AppError(400, "INVALID", "Attendance cannot be marked for a future date");
    await assertMonthsOpen(req.companyId, [date]);
    const ids = body.entries.map((e) => e.employeeId);
    const emps = await prisma.employee.findMany({ where: { id: { in: ids }, companyId: req.companyId } });
    const byId = Object.fromEntries(emps.map((e) => [e.id, e]));
    const existing = await prisma.attendance.findMany({ where: { companyId: req.companyId, date, employeeId: { in: ids } } });
    const leaveRows = new Set(existing.filter((a) => a.leaveId).map((a) => a.employeeId));
    let saved = 0;
    let skipped = 0;
    await prisma.$transaction(async (tx) => {
      for (const en of body.entries) {
        const emp = byId[en.employeeId];
        if (!emp) throw new AppError(400, "INVALID", "Employee not found");
        if (!employed(emp, date)) throw new AppError(400, "INVALID", `${emp.name} is not on the rolls on ${body.date}`);
        if (en.inTime && en.outTime && en.outTime < en.inTime) throw new AppError(400, "INVALID", `${emp.name}: out time is before in time`);
        // Days covered by an approved leave stay as leave; change them by cancelling the leave.
        if (leaveRows.has(emp.id)) { skipped++; continue; }
        if (["L", "HL"].includes(en.status)) throw new AppError(400, "INVALID", `${emp.name}: record leave through a leave request so balances stay correct`);
        const data = { status: en.status, inTime: en.inTime || null, outTime: en.outTime || null, otHours: en.otHours || 0, remarks: en.remarks || null };
        await tx.attendance.upsert({
          where: { employeeId_date: { employeeId: emp.id, date } },
          create: { ...data, companyId: req.companyId, employeeId: emp.id, date },
          update: data,
        });
        saved++;
      }
    }, TX);
    res.json({ data: { saved, skipped } });
  }));

  /** Month grid: one row per employee, one cell per day. */
  router.get("/hr/attendance/register", ...scoped, view, asyncHandler(async (req, res) => {
    const { year, month } = z.object({ year: z.coerce.number().int().min(2000).max(2100), month: z.coerce.number().int().min(1).max(12) }).parse(req.query);
    res.json({ data: await attendanceRegister(req.companyId, year, month) });
  }));

  // ---------------------------------------------------------------- Holidays

  router.get("/hr/holidays", ...scoped, view, asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    res.json({ data: await prisma.holiday.findMany({ where: { companyId: req.companyId, date: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) } }, orderBy: { date: "asc" } }) });
  }));

  router.post("/hr/holidays", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = z.object({ date: dateOnly, name: z.string().trim().min(2).max(100) }).parse(req.body);
    await assertMonthsOpen(req.companyId, [toDate(body.date)]);
    res.status(201).json({ data: await prisma.holiday.create({ data: { companyId: req.companyId, date: toDate(body.date), name: body.name } }) });
  }));

  router.delete("/hr/holidays/:id", ...scoped, manage, asyncHandler(async (req, res) => {
    const h = await prisma.holiday.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!h) throw new AppError(404, "NOT_FOUND", "Holiday not found");
    await assertMonthsOpen(req.companyId, [h.date]);
    await prisma.holiday.delete({ where: { id: h.id } });
    res.json({ data: { deleted: true } });
  }));

  // ---------------------------------------------------------------- Leave

  router.get("/hr/leave-types", ...scoped, view, asyncHandler(async (req, res) => {
    await ensureLeaveTypes(req.companyId);
    res.json({ data: await prisma.leaveType.findMany({ where: { companyId: req.companyId }, orderBy: { code: "asc" } }) });
  }));

  const leaveTypeSchema = z.object({
    code: z.string().trim().toUpperCase().min(1).max(8),
    name: z.string().trim().min(2).max(60),
    annualQuota: z.number().min(0).max(365),
    paid: z.boolean(),
    isActive: z.boolean().optional(),
  });
  router.post("/hr/leave-types", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = leaveTypeSchema.parse(req.body);
    res.status(201).json({ data: await prisma.leaveType.create({ data: { ...body, companyId: req.companyId } }) });
  }));
  router.put("/hr/leave-types/:id", ...scoped, manage, asyncHandler(async (req, res) => {
    const t = await prisma.leaveType.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!t) throw new AppError(404, "NOT_FOUND", "Leave type not found");
    res.json({ data: await prisma.leaveType.update({ where: { id: t.id }, data: leaveTypeSchema.parse(req.body) }) });
  }));

  router.get("/hr/leaves", ...scoped, view, asyncHandler(async (req, res) => {
    const where = { companyId: req.companyId };
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.employeeId) where.employeeId = String(req.query.employeeId);
    const data = await prisma.leaveRequest.findMany({
      where,
      include: { employee: { select: { id: true, name: true, code: true, department: true } }, leaveType: true },
      orderBy: [{ status: "asc" }, { fromDate: "desc" }],
      take: 500,
    });
    res.json({ data });
  }));

  router.get("/hr/leave-balances/:employeeId", ...scoped, view, asyncHandler(async (req, res) => {
    const e = await prisma.employee.findFirst({ where: { id: req.params.employeeId, companyId: req.companyId } });
    if (!e) throw new AppError(404, "NOT_FOUND", "Employee not found");
    res.json({ data: await leaveBalances(req.companyId, e.id) });
  }));

  router.post("/hr/leaves", ...scoped, manage, asyncHandler(async (req, res) => {
    const body = z.object({
      employeeId: z.string().uuid(),
      leaveTypeId: z.string().uuid(),
      fromDate: dateOnly,
      toDate: dateOnly,
      halfDay: z.boolean().optional(),
      reason: z.string().trim().max(500).optional(),
    }).parse(req.body);
    const [emp, type] = await Promise.all([
      prisma.employee.findFirst({ where: { id: body.employeeId, companyId: req.companyId } }),
      prisma.leaveType.findFirst({ where: { id: body.leaveTypeId, companyId: req.companyId, isActive: true } }),
    ]);
    if (!emp) throw new AppError(400, "INVALID", "Employee not found");
    if (emp.status !== "ACTIVE") throw new AppError(400, "INVALID", `${emp.name} is not active`);
    if (!type) throw new AppError(400, "INVALID", "Leave type not found");
    const from = toDate(body.fromDate);
    const to = toDate(body.toDate);
    if (to < from) throw new AppError(400, "INVALID", "To date is before from date");
    if (body.halfDay && body.fromDate !== body.toDate) throw new AppError(400, "INVALID", "Half-day leave must be a single day");
    if ((to - from) / 86400000 > 90) throw new AppError(400, "INVALID", "A single request can cover at most 90 days");
    const { days } = await leaveWorkingDays(req.companyId, emp, from, to, body.halfDay);
    if (!days) throw new AppError(400, "INVALID", "The selected dates are all weekly offs or holidays");
    const overlap = await prisma.leaveRequest.findFirst({
      where: { employeeId: emp.id, status: { in: ["PENDING", "APPROVED"] }, fromDate: { lte: to }, toDate: { gte: from } },
    });
    if (overlap) throw new AppError(409, "OVERLAP", `Overlaps an existing ${overlap.status.toLowerCase()} leave (${ymd(overlap.fromDate)} to ${ymd(overlap.toDate)})`);
    const data = await prisma.leaveRequest.create({
      data: { companyId: req.companyId, employeeId: emp.id, leaveTypeId: type.id, fromDate: from, toDate: to, halfDay: Boolean(body.halfDay), days, reason: body.reason },
      include: { employee: true, leaveType: true },
    });
    const bal = (await leaveBalances(req.companyId, emp.id, fyRange(from))).find((b) => b.leaveTypeId === type.id);
    res.status(201).json({ data, warning: bal?.balance != null && bal.balance - bal.pending < 0 ? `Balance after approval would be ${r2(bal.balance - bal.pending)} day(s)` : null });
  }));

  router.post("/hr/leaves/:id/approve", ...scoped, manage, asyncHandler(async (req, res) => {
    const note = z.object({ note: z.string().max(500).optional() }).parse(req.body || {}).note;
    const lr = await prisma.leaveRequest.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { employee: true, leaveType: true } });
    if (!lr) throw new AppError(404, "NOT_FOUND", "Leave request not found");
    if (lr.status !== "PENDING") throw new AppError(400, "INVALID", `Leave is already ${lr.status.toLowerCase()}`);
    const { dates } = await leaveWorkingDays(req.companyId, lr.employee, lr.fromDate, lr.toDate, lr.halfDay);
    await assertMonthsOpen(req.companyId, dates);
    if (lr.leaveType.paid && Number(lr.leaveType.annualQuota) > 0) {
      const bal = (await leaveBalances(req.companyId, lr.employeeId, fyRange(lr.fromDate))).find((b) => b.leaveTypeId === lr.leaveTypeId);
      if (bal.balance - Number(lr.days) < -0.001) {
        throw new AppError(400, "NO_BALANCE", `${lr.employee.name} has only ${bal.balance} day(s) of ${lr.leaveType.code} left. Use loss-of-pay leave for the rest.`);
      }
    }
    const data = await prisma.$transaction(async (tx) => {
      const moved = await tx.leaveRequest.updateMany({
        where: { id: lr.id, status: "PENDING" },
        data: { status: "APPROVED", decidedById: req.user.id, decidedAt: new Date(), decisionNote: note || null },
      });
      if (!moved.count) throw new AppError(409, "CONFLICT", "Leave was updated by someone else. Reload and try again.");
      for (const d of dates) {
        const row = { status: lr.halfDay ? "HL" : "L", leaveId: lr.id, remarks: `${lr.leaveType.code} leave` };
        await tx.attendance.upsert({
          where: { employeeId_date: { employeeId: lr.employeeId, date: d } },
          create: { ...row, companyId: req.companyId, employeeId: lr.employeeId, date: d },
          update: row,
        });
      }
      return tx.leaveRequest.findUnique({ where: { id: lr.id }, include: { employee: true, leaveType: true } });
    }, TX);
    res.json({ data });
  }));

  router.post("/hr/leaves/:id/reject", ...scoped, manage, asyncHandler(async (req, res) => {
    const { note } = z.object({ note: z.string().trim().min(3, "Give a reason") }).parse(req.body || {});
    const moved = await prisma.leaveRequest.updateMany({
      where: { id: req.params.id, companyId: req.companyId, status: "PENDING" },
      data: { status: "REJECTED", decidedById: req.user.id, decidedAt: new Date(), decisionNote: note },
    });
    if (!moved.count) throw new AppError(400, "INVALID", "Only pending leave can be rejected");
    res.json({ data: await prisma.leaveRequest.findUnique({ where: { id: req.params.id } }) });
  }));

  router.post("/hr/leaves/:id/cancel", ...scoped, manage, asyncHandler(async (req, res) => {
    const lr = await prisma.leaveRequest.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!lr) throw new AppError(404, "NOT_FOUND", "Leave request not found");
    if (!["PENDING", "APPROVED"].includes(lr.status)) throw new AppError(400, "INVALID", `Leave is already ${lr.status.toLowerCase()}`);
    if (lr.status === "APPROVED") await assertMonthsOpen(req.companyId, eachDay(lr.fromDate, lr.toDate));
    await prisma.$transaction(async (tx) => {
      const moved = await tx.leaveRequest.updateMany({ where: { id: lr.id, status: lr.status }, data: { status: "CANCELLED", decidedById: req.user.id, decidedAt: new Date() } });
      if (!moved.count) throw new AppError(409, "CONFLICT", "Leave was updated by someone else. Reload and try again.");
      await tx.attendance.deleteMany({ where: { leaveId: lr.id } });
    }, TX);
    res.json({ data: { cancelled: true } });
  }));
}

/** Shared with reports. */
export async function attendanceRegister(companyId, year, month) {
  const from = monthStart(year, month);
  const to = monthEnd(year, month);
  const n = daysInMonth(year, month);
  const [emps, rows, hol] = await Promise.all([
    prisma.employee.findMany({ where: { companyId, joinDate: { lte: to }, OR: [{ leaveDate: null }, { leaveDate: { gte: from } }] }, orderBy: { name: "asc" } }),
    prisma.attendance.findMany({ where: { companyId, date: { gte: from, lte: to } } }),
    holidaySet(companyId, from, to),
  ]);
  const map = new Map(rows.map((r) => [`${r.employeeId}|${ymd(r.date)}`, r]));
  const today = toDate(todayStr());
  const grid = emps.map((e) => {
    const cells = [];
    const count = { P: 0, A: 0, HD: 0, L: 0, HL: 0, OD: 0, WO: 0, H: 0, unmarked: 0 };
    let ot = 0;
    for (let d = 1; d <= n; d++) {
      const date = new Date(Date.UTC(year, month - 1, d));
      if (!employed(e, date)) { cells.push(""); continue; }
      const r = map.get(`${e.id}|${ymd(date)}`);
      let s = r?.status || (hol.has(ymd(date)) ? "H" : isWeeklyOff(e, date) ? "WO" : null);
      if (!s) { s = date > today ? "" : "·"; if (date <= today) count.unmarked++; }
      else count[s] = (count[s] || 0) + 1;
      if (r) ot += Number(r.otHours);
      cells.push(s);
    }
    return { employeeId: e.id, code: e.code, name: e.name, department: e.department, cells, count, otHours: r2(ot) };
  });
  return { year, month, days: n, holidays: [...hol.entries()].map(([date, name]) => ({ date, name })), rows: grid };
}
