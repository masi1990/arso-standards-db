import type { NextFunction, Request, Response, Router } from "express";
import express from "express";
import { Prisma, type PrismaClient } from "@prisma/client";

import { requireRole } from "../middleware/adminAuth.middleware.js";

type ControllerDeps = {
  prisma: PrismaClient;
};

class TariffCatalogError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "TariffCatalogError";
  }
}

function asString(v: unknown): string {
  return String(v ?? "").trim();
}

function digitsOnly(s: string): string {
  return String(s ?? "").replace(/\D/g, "");
}

/** Normalize 4-digit HS heading (digits only). */
function normalizeHeadingDigits(input: string): string {
  const d = digitsOnly(input).slice(0, 4);
  return d.length === 4 ? d : "";
}

/** Display form XX.XX from 4 digits. */
function formatHeadingDisplay(digits4: string): string {
  const d = digitsOnly(digits4).slice(0, 4);
  if (d.length !== 4) return "";
  return `${d.slice(0, 2)}.${d.slice(2, 4)}`;
}

/** 8-digit tariff line -> XXXX.XX.XX */
function formatLineHsCodeFromDigits(d8: string): string {
  const d = digitsOnly(d8).slice(0, 8);
  if (d.length !== 8) return "";
  return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`;
}

function parseLineHsCode(raw: string): string {
  const d = digitsOnly(raw);
  if (d.length !== 8) return "";
  return formatLineHsCodeFromDigits(d);
}

function parsePageAndLimit(q: Record<string, unknown>): { page: number; limit: number } {
  const pageRaw = q.page;
  const limitRaw = q.limit;
  const page = pageRaw == null ? 1 : Math.max(1, Math.floor(Number(pageRaw)));
  const limit = limitRaw == null ? 50 : Math.min(200, Math.max(1, Math.floor(Number(limitRaw))));
  return { page, limit };
}

function parseOptionalJson(v: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (v === undefined) return undefined;
  if (v === null) return Prisma.JsonNull;
  if (typeof v === "object") return v as Prisma.InputJsonValue;
  return undefined;
}

export function createTariffCatalogController(deps: ControllerDeps): Router {
  const router = express.Router();
  const readRole = requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]);
  const writeRole = requireRole(["SUPER_ADMIN", "STANDARD_MANAGER"]);

  // -------------------------------------------------------------------------
  // HS headings (4-digit TariffHeading)
  // -------------------------------------------------------------------------

  router.get("/headings", readRole, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit } = parsePageAndLimit(req.query as Record<string, unknown>);
      const q = asString((req.query as { q?: string }).q).toLowerCase();

      const qDigits = digitsOnly(q);
      const where: Prisma.TariffHeadingWhereInput = q
        ? {
            OR: [
              ...(qDigits.length ? [{ digits: { contains: qDigits } }] : []),
              { displayCode: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
            ],
          }
        : {};

      const [total, rows] = await Promise.all([
        deps.prisma.tariffHeading.count({ where }),
        deps.prisma.tariffHeading.findMany({
          where,
          orderBy: { digits: "asc" },
          skip: (page - 1) * limit,
          take: limit,
          include: {
            _count: { select: { lines: true } },
          },
        }),
      ]);

      return res.json({
        total,
        page,
        limit,
        items: rows.map((h) => ({
          digits: h.digits,
          displayCode: h.displayCode,
          description: h.description,
          lineCount: h._count.lines,
          createdAt: h.createdAt,
          updatedAt: h.updatedAt,
        })),
      });
    } catch (e) {
      return next(e);
    }
  });

  router.post("/headings", writeRole, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body ?? {};
      const digitsRaw = asString(body.digits);
      const digits = normalizeHeadingDigits(digitsRaw);
      if (!digits) throw new TariffCatalogError(400, "digits must be exactly 4 numeric characters", "HEADING_DIGITS_INVALID");

      const displayCodeIn = asString(body.displayCode);
      const displayCode = displayCodeIn ? displayCodeIn : formatHeadingDisplay(digits);
      if (!displayCode || displayCode.length > 5) {
        throw new TariffCatalogError(400, "displayCode is invalid", "HEADING_DISPLAY_INVALID");
      }

      const description = body.description == null || body.description === "" ? null : String(body.description);

      const created = await deps.prisma.tariffHeading.create({
        data: {
          digits,
          displayCode,
          description,
        },
      });

      return res.status(201).json({
        digits: created.digits,
        displayCode: created.displayCode,
        description: created.description,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return next(new TariffCatalogError(409, "A heading with this digits or display code already exists", "HEADING_DUPLICATE"));
      }
      return next(e);
    }
  });

  router.put("/headings/:digits", writeRole, async (req: Request<{ digits: string }>, res: Response, next: NextFunction) => {
    try {
      const digitsParam = normalizeHeadingDigits(req.params.digits ?? "");
      if (!digitsParam) throw new TariffCatalogError(400, "Invalid heading digits in path", "HEADING_DIGITS_INVALID");

      const existing = await deps.prisma.tariffHeading.findUnique({ where: { digits: digitsParam } });
      if (!existing) throw new TariffCatalogError(404, "Heading not found", "HEADING_NOT_FOUND");

      const body = req.body ?? {};
      const displayCodeIn = asString(body.displayCode);
      const displayCode = displayCodeIn ? displayCodeIn : existing.displayCode;
      const description = body.description === undefined ? existing.description : body.description == null || body.description === "" ? null : String(body.description);

      const updated = await deps.prisma.tariffHeading.update({
        where: { digits: digitsParam },
        data: { displayCode, description },
      });

      return res.json({
        digits: updated.digits,
        displayCode: updated.displayCode,
        description: updated.description,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return next(new TariffCatalogError(409, "displayCode conflicts with another heading", "HEADING_DISPLAY_CONFLICT"));
      }
      return next(e);
    }
  });

  router.delete("/headings/:digits", writeRole, async (req: Request<{ digits: string }>, res: Response, next: NextFunction) => {
    try {
      const digitsParam = normalizeHeadingDigits(req.params.digits ?? "");
      if (!digitsParam) throw new TariffCatalogError(400, "Invalid heading digits in path", "HEADING_DIGITS_INVALID");

      const lineCount = await deps.prisma.tariffLine.count({ where: { headingDigits: digitsParam } });
      if (lineCount > 0) {
        throw new TariffCatalogError(
          409,
          `Cannot delete heading: ${lineCount} tariff line(s) still reference it. Remove or reassign those lines first.`,
          "HEADING_HAS_LINES",
          { lineCount },
        );
      }

      await deps.prisma.tariffHeading.delete({ where: { digits: digitsParam } });
      return res.json({ ok: true });
    } catch (e) {
      return next(e);
    }
  });

  // -------------------------------------------------------------------------
  // Tariff lines (8-digit HS codes)
  // -------------------------------------------------------------------------

  router.get("/lines", readRole, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit } = parsePageAndLimit(req.query as Record<string, unknown>);
      const q = asString((req.query as { q?: string }).q);
      const headingDigits = normalizeHeadingDigits(asString((req.query as { headingDigits?: string }).headingDigits));
      const activeRaw = (req.query as { isActive?: string }).isActive;
      const isActive =
        activeRaw === undefined || activeRaw === "" ? undefined : activeRaw === "true" ? true : activeRaw === "false" ? false : undefined;

      const where: Prisma.TariffLineWhereInput = {};
      if (isActive !== undefined) where.isActive = isActive;
      if (headingDigits) where.headingDigits = headingDigits;

      if (q) {
        const qDigits = digitsOnly(q);
        where.OR = [
          { hsCode: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
          { headingRef: { description: { contains: q, mode: "insensitive" } } },
          ...(qDigits.length >= 4 ? [{ hsCode: { contains: qDigits } } as const] : []),
        ];
      }

      const [total, rows] = await Promise.all([
        deps.prisma.tariffLine.count({ where }),
        deps.prisma.tariffLine.findMany({
          where,
          orderBy: { hsCode: "asc" },
          skip: (page - 1) * limit,
          take: limit,
          include: {
            headingRef: { select: { digits: true, displayCode: true, description: true } },
            _count: {
              select: {
                standardMappings: { where: { validTo: null } },
              },
            },
          },
        }),
      ]);

      return res.json({
        total,
        page,
        limit,
        items: rows.map((r) => ({
          hsCode: r.hsCode,
          heading: r.heading,
          headingDigits: r.headingDigits,
          headingRef: r.headingRef,
          /** 4-digit heading catalog description (TariffHeading), when linked. */
          headingDescription: r.headingRef?.description ?? null,
          /** Tariff line / HS code description (TariffLine). */
          lineDescription: r.description,
          description: r.description,
          baseRate: r.baseRate != null ? r.baseRate.toString() : null,
          yearlyRates: r.yearlyRates,
          unit: r.unit,
          effectiveFrom: r.effectiveFrom,
          isActive: r.isActive,
          activeMappingCount: r._count.standardMappings,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        })),
      });
    } catch (e) {
      return next(e);
    }
  });

  router.get("/lines/:hsCode", readRole, async (req: Request<{ hsCode: string }>, res: Response, next: NextFunction) => {
    try {
      const hsCode = decodeURIComponent(asString(req.params.hsCode));
      if (!hsCode) throw new TariffCatalogError(400, "Missing hsCode", "HSCODE_MISSING");

      const row = await deps.prisma.tariffLine.findUnique({
        where: { hsCode },
        include: {
          headingRef: { select: { digits: true, displayCode: true, description: true } },
          _count: {
            select: {
              standardMappings: { where: { validTo: null } },
            },
          },
        },
      });
      if (!row) throw new TariffCatalogError(404, "Tariff line not found", "TARIFF_LINE_NOT_FOUND");

      return res.json({
        hsCode: row.hsCode,
        heading: row.heading,
        headingDigits: row.headingDigits,
        headingRef: row.headingRef,
        headingDescription: row.headingRef?.description ?? null,
        lineDescription: row.description,
        description: row.description,
        baseRate: row.baseRate != null ? row.baseRate.toString() : null,
        yearlyRates: row.yearlyRates,
        unit: row.unit,
        effectiveFrom: row.effectiveFrom,
        isActive: row.isActive,
        activeMappingCount: row._count.standardMappings,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      });
    } catch (e) {
      return next(e);
    }
  });

  router.post("/lines", writeRole, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body ?? {};
      const hsCode = parseLineHsCode(asString(body.hsCode));
      if (!hsCode) throw new TariffCatalogError(400, "hsCode must resolve to 8 digits (tariff line)", "HSCODE_INVALID");

      const headingDigitsIn = asString(body.headingDigits);
      const headingDigits = headingDigitsIn ? normalizeHeadingDigits(headingDigitsIn) : normalizeHeadingDigits(hsCode);
      if (!headingDigits) throw new TariffCatalogError(400, "Could not derive heading (4 digits) from hsCode", "HEADING_DIGITS_INVALID");

      const headingRow = await deps.prisma.tariffHeading.findUnique({ where: { digits: headingDigits } });
      const headingText = headingRow ? headingRow.displayCode : formatHeadingDisplay(headingDigits);

      const description = body.description == null || body.description === "" ? null : String(body.description);
      const unit = body.unit == null || body.unit === "" ? null : String(body.unit);
      const isActive = typeof body.isActive === "boolean" ? body.isActive : true;

      let baseRate: Prisma.Decimal | null = null;
      if (body.baseRate != null && body.baseRate !== "") {
        try {
          baseRate = new Prisma.Decimal(String(body.baseRate));
        } catch {
          throw new TariffCatalogError(400, "baseRate is not a valid number", "BASERATE_INVALID");
        }
      }

      let effectiveFrom: Date | null = null;
      if (body.effectiveFrom) {
        const d = new Date(String(body.effectiveFrom));
        if (Number.isNaN(d.getTime())) throw new TariffCatalogError(400, "effectiveFrom is not a valid date", "EFFECTIVE_INVALID");
        effectiveFrom = d;
      }

      const yearlyRates = parseOptionalJson(body.yearlyRates);
      const data: Prisma.TariffLineCreateInput = {
        hsCode,
        heading: headingText,
        ...(headingRow ? { headingRef: { connect: { digits: headingDigits } } } : {}),
        description,
        baseRate,
        unit,
        effectiveFrom,
        isActive,
        ...(yearlyRates !== undefined ? { yearlyRates } : {}),
      };

      const created = await deps.prisma.tariffLine.create({ data });
      return res.status(201).json({
        hsCode: created.hsCode,
        heading: created.heading,
        headingDigits: created.headingDigits,
        description: created.description,
        baseRate: created.baseRate != null ? created.baseRate.toString() : null,
        yearlyRates: created.yearlyRates,
        unit: created.unit,
        effectiveFrom: created.effectiveFrom,
        isActive: created.isActive,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return next(new TariffCatalogError(409, "A tariff line with this hsCode already exists", "TARIFF_LINE_DUPLICATE"));
      }
      return next(e);
    }
  });

  router.put("/lines/:hsCode", writeRole, async (req: Request<{ hsCode: string }>, res: Response, next: NextFunction) => {
    try {
      const hsCodeParam = decodeURIComponent(asString(req.params.hsCode));
      if (!hsCodeParam) throw new TariffCatalogError(400, "Missing hsCode", "HSCODE_MISSING");

      const existing = await deps.prisma.tariffLine.findUnique({ where: { hsCode: hsCodeParam } });
      if (!existing) throw new TariffCatalogError(404, "Tariff line not found", "TARIFF_LINE_NOT_FOUND");

      const body = req.body ?? {};

      const headingDigitsIn = body.headingDigits !== undefined ? asString(body.headingDigits) : "";
      const headingDigits = headingDigitsIn ? normalizeHeadingDigits(headingDigitsIn) : existing.headingDigits ?? normalizeHeadingDigits(existing.hsCode);
      if (!headingDigits) throw new TariffCatalogError(400, "headingDigits invalid", "HEADING_DIGITS_INVALID");

      const headingRow = await deps.prisma.tariffHeading.findUnique({ where: { digits: headingDigits } });
      const headingText = headingRow ? headingRow.displayCode : formatHeadingDisplay(headingDigits);

      const description = body.description === undefined ? existing.description : body.description == null || body.description === "" ? null : String(body.description);
      const unit = body.unit === undefined ? existing.unit : body.unit == null || body.unit === "" ? null : String(body.unit);
      const isActive = typeof body.isActive === "boolean" ? body.isActive : existing.isActive;

      let baseRate: Prisma.Decimal | null | undefined = undefined;
      if (body.baseRate !== undefined) {
        if (body.baseRate == null || body.baseRate === "") baseRate = null;
        else {
          try {
            baseRate = new Prisma.Decimal(String(body.baseRate));
          } catch {
            throw new TariffCatalogError(400, "baseRate is not a valid number", "BASERATE_INVALID");
          }
        }
      }

      let effectiveFrom: Date | null | undefined = undefined;
      if (body.effectiveFrom !== undefined) {
        if (body.effectiveFrom == null || body.effectiveFrom === "") effectiveFrom = null;
        else {
          const d = new Date(String(body.effectiveFrom));
          if (Number.isNaN(d.getTime())) throw new TariffCatalogError(400, "effectiveFrom is not a valid date", "EFFECTIVE_INVALID");
          effectiveFrom = d;
        }
      }

      const yearlyRates = parseOptionalJson(body.yearlyRates);

      const data: Prisma.TariffLineUpdateInput = {
        heading: headingText,
        ...(headingRow ? { headingRef: { connect: { digits: headingDigits } } } : { headingRef: { disconnect: true } }),
        description,
        unit,
        isActive,
        ...(baseRate !== undefined ? { baseRate } : {}),
        ...(effectiveFrom !== undefined ? { effectiveFrom } : {}),
        ...(yearlyRates !== undefined ? { yearlyRates } : {}),
      };

      const updated = await deps.prisma.tariffLine.update({
        where: { hsCode: hsCodeParam },
        data,
      });

      return res.json({
        hsCode: updated.hsCode,
        heading: updated.heading,
        headingDigits: updated.headingDigits,
        description: updated.description,
        baseRate: updated.baseRate != null ? updated.baseRate.toString() : null,
        yearlyRates: updated.yearlyRates,
        unit: updated.unit,
        effectiveFrom: updated.effectiveFrom,
        isActive: updated.isActive,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      });
    } catch (e) {
      return next(e);
    }
  });

  router.delete("/lines/:hsCode", writeRole, async (req: Request<{ hsCode: string }>, res: Response, next: NextFunction) => {
    try {
      const hsCodeParam = decodeURIComponent(asString(req.params.hsCode));
      if (!hsCodeParam) throw new TariffCatalogError(400, "Missing hsCode", "HSCODE_MISSING");

      const mappingCount = await deps.prisma.standardHSMapping.count({
        where: { hsCode: hsCodeParam, validTo: null },
      });
      if (mappingCount > 0) {
        throw new TariffCatalogError(
          409,
          `Cannot delete: ${mappingCount} active standard mapping(s) use this HS code. Remove mappings or deactivate the line instead.`,
          "TARIFF_LINE_HAS_MAPPINGS",
          { mappingCount },
        );
      }

      await deps.prisma.tariffLine.delete({ where: { hsCode: hsCodeParam } });
      return res.json({ ok: true });
    } catch (e) {
      return next(e);
    }
  });

  return router;
}
