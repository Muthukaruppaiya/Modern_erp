import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";

/** Date-only values are stored as UTC midnight; all HR day maths uses UTC getters. */
export const ymd = (d) => new Date(d).toISOString().slice(0, 10);
export const toDate = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00.000Z`);
export const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const monthStart = (year, month) => new Date(Date.UTC(year, month - 1, 1));
export const monthEnd = (year, month) => new Date(Date.UTC(year, month - 1, daysInMonth(year, month)));
export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine((s) => !Number.isNaN(toDate(s).getTime()), "Invalid date");
/** Today's date as YYYY-MM-DD on the server's local clock (IST for an Indian install). */
export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function eachDay(from, to) {
  const out = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 86400000) out.push(new Date(t));
  return out;
}

/** "0,6" → Sunday + Saturday off. */
export function isWeeklyOff(employee, date) {
  return String(employee.weeklyOff ?? "0").split(",").filter((x) => x !== "").map(Number).includes(date.getUTCDay());
}

export async function holidaySet(companyId, from, to) {
  const rows = await prisma.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } } });
  return new Map(rows.map((h) => [ymd(h.date), h.name]));
}

/** Indian financial year (Apr–Mar) containing `date`. */
export function fyRange(date = new Date()) {
  const y = date.getUTCMonth() >= 3 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  return { from: new Date(Date.UTC(y, 3, 1)), to: new Date(Date.UTC(y + 1, 2, 31)), code: `${y}-${String(y + 1).slice(-2)}` };
}

export function employed(employee, date) {
  if (date < new Date(employee.joinDate)) return false;
  if (employee.leaveDate && date > new Date(employee.leaveDate)) return false;
  return true;
}

/** Working days of a leave for this employee (weekly offs and holidays are not counted). */
export async function leaveWorkingDays(companyId, employee, from, to, halfDay) {
  const hol = await holidaySet(companyId, from, to);
  const days = eachDay(from, to).filter((d) => !isWeeklyOff(employee, d) && !hol.has(ymd(d)) && employed(employee, d));
  if (halfDay) return { days: days.length ? 0.5 : 0, dates: days };
  return { days: days.length, dates: days };
}

export const DEFAULT_LEAVE_TYPES = [
  { code: "CL", name: "Casual leave", annualQuota: 12, paid: true },
  { code: "SL", name: "Sick leave", annualQuota: 12, paid: true },
  { code: "EL", name: "Earned leave", annualQuota: 15, paid: true },
  { code: "LOP", name: "Loss of pay", annualQuota: 0, paid: false },
];

const ensuredLeave = new Set();
export async function ensureLeaveTypes(companyId) {
  if (ensuredLeave.has(companyId)) return;
  const count = await prisma.leaveType.count({ where: { companyId } });
  if (!count) {
    await prisma.leaveType.createMany({ data: DEFAULT_LEAVE_TYPES.map((t) => ({ ...t, companyId })), skipDuplicates: true });
  }
  ensuredLeave.add(companyId);
}

/** Leave taken / pending / balance per type for one employee in a financial year. */
export async function leaveBalances(companyId, employeeId, fy = fyRange()) {
  const [types, reqs] = await Promise.all([
    prisma.leaveType.findMany({ where: { companyId }, orderBy: { code: "asc" } }),
    prisma.leaveRequest.findMany({
      where: { companyId, employeeId, status: { in: ["APPROVED", "PENDING"] }, fromDate: { gte: fy.from, lte: fy.to } },
    }),
  ]);
  return types.map((t) => {
    const taken = r2(reqs.filter((r) => r.leaveTypeId === t.id && r.status === "APPROVED").reduce((s, r) => s + Number(r.days), 0));
    const pending = r2(reqs.filter((r) => r.leaveTypeId === t.id && r.status === "PENDING").reduce((s, r) => s + Number(r.days), 0));
    const quota = Number(t.annualQuota);
    const limited = t.paid && quota > 0;
    return { leaveTypeId: t.id, code: t.code, name: t.name, paid: t.paid, quota, taken, pending, balance: limited ? r2(quota - taken) : null };
  });
}

/** Attendance/leave in a month whose payroll is finalised or paid must not change. */
export async function assertMonthsOpen(companyId, dates) {
  const keys = [...new Set(dates.map((d) => `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`))];
  for (const k of keys) {
    const [year, month] = k.split("-").map(Number);
    const run = await prisma.payrollRun.findUnique({ where: { companyId_year_month: { companyId, year, month } } });
    if (run && run.status !== "DRAFT") {
      throw new AppError(400, "PERIOD_LOCKED", `Payroll for ${MONTHS[month - 1]} ${year} is ${run.status.toLowerCase()} — reopen it before changing attendance or leave`);
    }
  }
}
