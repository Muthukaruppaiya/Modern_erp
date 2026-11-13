import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler, AppError } from "../../lib/errors.js";
import { requireAuth, companyScope, requirePermission } from "../../middleware/auth.js";
import { nextMasterNumber } from "../../lib/numbering.js";

export function crmRoutes(router) {
  const scoped = [requireAuth, companyScope];

  router.get("/crm/leads", ...scoped, requirePermission("crm.view"), asyncHandler(async (req, res) => {
    res.json({ data: await prisma.crmLead.findMany({ where: { companyId: req.companyId }, orderBy: { createdAt: "desc" } }) });
  }));

  router.get("/crm/leads/:id", ...scoped, requirePermission("crm.view"), asyncHandler(async (req, res) => {
    const data = await prisma.crmLead.findFirst({
      where: { id: req.params.id, companyId: req.companyId },
      include: { activities: { orderBy: { createdAt: "desc" } }, opportunities: true, tickets: true },
    });
    if (!data) throw new AppError(404, "NOT_FOUND", "Lead not found");
    res.json({ data });
  }));

  router.post("/crm/leads", ...scoped, requirePermission("crm.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().min(1),
      companyName: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().optional(),
      source: z.string().optional(),
      status: z.string().optional(),
      value: z.number().nonnegative().optional(),
      notes: z.string().optional(),
    }).parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextMasterNumber(tx, { companyId: req.companyId, seriesKey: "LEAD" });
      return tx.crmLead.create({ data: { ...body, value: body.value || 0, number, companyId: req.companyId } });
    });
    res.status(201).json({ data });
  }));

  router.post("/crm/leads/:id/activities", ...scoped, requirePermission("crm.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      type: z.string().optional(),
      subject: z.string().min(1),
      notes: z.string().optional(),
      dueAt: z.string().optional(),
    }).parse(req.body);
    const lead = await prisma.crmLead.findFirst({ where: { id: req.params.id, companyId: req.companyId } });
    if (!lead) throw new AppError(404, "NOT_FOUND", "Lead not found");
    const data = await prisma.crmActivity.create({
      data: {
        companyId: req.companyId,
        leadId: lead.id,
        type: body.type || "NOTE",
        subject: body.subject,
        notes: body.notes,
        dueAt: body.dueAt ? new Date(body.dueAt) : null,
      },
    });
    res.status(201).json({ data });
  }));

  router.get("/crm/opportunities", ...scoped, requirePermission("crm.view"), asyncHandler(async (req, res) => {
    res.json({ data: await prisma.crmOpportunity.findMany({ where: { companyId: req.companyId }, include: { lead: true }, orderBy: { createdAt: "desc" } }) });
  }));

  router.get("/crm/opportunities/:id", ...scoped, requirePermission("crm.view"), asyncHandler(async (req, res) => {
    const data = await prisma.crmOpportunity.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lead: true } });
    if (!data) throw new AppError(404, "NOT_FOUND", "Opportunity not found");
    res.json({ data });
  }));

  router.post("/crm/opportunities", ...scoped, requirePermission("crm.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      title: z.string().min(1),
      leadId: z.string().uuid().optional(),
      stage: z.string().optional(),
      amount: z.number().nonnegative().optional(),
      closeDate: z.string().optional(),
      notes: z.string().optional(),
    }).parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextMasterNumber(tx, { companyId: req.companyId, seriesKey: "OPPORTUNITY" });
      return tx.crmOpportunity.create({
        data: {
          companyId: req.companyId,
          number,
          title: body.title,
          leadId: body.leadId || null,
          stage: body.stage || "QUALIFY",
          amount: body.amount || 0,
          closeDate: body.closeDate ? new Date(body.closeDate) : null,
          notes: body.notes,
        },
      });
    });
    res.status(201).json({ data });
  }));

  router.get("/crm/tickets", ...scoped, requirePermission("crm.view"), asyncHandler(async (req, res) => {
    res.json({ data: await prisma.crmTicket.findMany({ where: { companyId: req.companyId }, include: { lead: true }, orderBy: { createdAt: "desc" } }) });
  }));

  router.get("/crm/tickets/:id", ...scoped, requirePermission("crm.view"), asyncHandler(async (req, res) => {
    const data = await prisma.crmTicket.findFirst({ where: { id: req.params.id, companyId: req.companyId }, include: { lead: true } });
    if (!data) throw new AppError(404, "NOT_FOUND", "Ticket not found");
    res.json({ data });
  }));

  router.post("/crm/tickets", ...scoped, requirePermission("crm.manage"), asyncHandler(async (req, res) => {
    const body = z.object({
      subject: z.string().min(1),
      leadId: z.string().uuid().optional(),
      priority: z.string().optional(),
      status: z.string().optional(),
      notes: z.string().optional(),
    }).parse(req.body);
    const data = await prisma.$transaction(async (tx) => {
      const number = await nextMasterNumber(tx, { companyId: req.companyId, seriesKey: "TICKET" });
      return tx.crmTicket.create({
        data: {
          companyId: req.companyId,
          number,
          subject: body.subject,
          leadId: body.leadId || null,
          priority: body.priority || "MEDIUM",
          status: body.status || "OPEN",
          notes: body.notes,
        },
      });
    });
    res.status(201).json({ data });
  }));
}
