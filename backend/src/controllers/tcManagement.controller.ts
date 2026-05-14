import type { NextFunction, Request, Response, Router } from "express";
import express from "express";
import { Prisma, type AdminRole, type PrismaClient, type VerificationStatus } from "@prisma/client";

import { parseCsv, serializeCsvRow } from "../utils/csv.js";

import type { THC } from "@prisma/client";
import type { TechnicalCommittee } from "@prisma/client";

import { THCManagerService } from "../services/thcManager.service.js";
import { requireRole } from "../middleware/adminAuth.middleware.js";

type ControllerDeps = {
  prisma: PrismaClient;
  thcManagerService: THCManagerService;
};

class TcManagementControllerError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "TcManagementControllerError";
  }
}

function asString(v: unknown): string {
  return String(v ?? "").trim();
}

function normalizeHsHeading(input: string): string {
  // Dashboard filtering extracts the first 4 digits of HS headings (e.g. "71xx" from "0714.10.00").
  const digits = String(input ?? "").replace(/\D/g, "").slice(0, 4);
  return digits.length === 4 ? digits : "";
}

function formatHsHeading(digits4: string): string {
  const d = String(digits4 ?? "").replace(/\D/g, "").slice(0, 4);
  if (d.length !== 4) return "";
  return `${d.slice(0, 2)}.${d.slice(2, 4)}`;
}

function hsDigitsLen(input: string): number {
  return String(input ?? "").replace(/\D/g, "").length;
}

function parseOptionalBoolean(v: unknown): boolean | undefined {
  if (v == null) return undefined;
  const s = String(v).trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return undefined;
}

function pct(verified: number, total: number): number {
  if (total <= 0) return 0;
  const p = (verified / total) * 100;
  return Math.round(p * 100) / 100;
}

async function computeVerificationProgress(prisma: PrismaClient, thcId: string) {
  const [totalStandards, verifiedStandards] = await Promise.all([
    prisma.standard.count({ where: { thcId } }),
    prisma.standard.count({ where: { thcId, isVerified: true } }),
  ]);

  return {
    verifiedStandards,
    totalStandards,
    percent: pct(verifiedStandards, totalStandards),
  };
}

/**
 * Per-THC breakdown: standards linked to a `TechnicalCommittee` under the same SHS vs the rest
 * (no TC, or TC not under this SHS). Matches how TC list `_count.standards` rolls up when data is consistent.
 */
async function standardTcAssignmentCountsByThc(
  prisma: PrismaClient,
  thcIds: string[],
): Promise<Map<string, { standardCountUnderTcs: number; standardCountNotUnderTcs: number }>> {
  const map = new Map<string, { standardCountUnderTcs: number; standardCountNotUnderTcs: number }>();
  for (const id of thcIds) {
    map.set(id, { standardCountUnderTcs: 0, standardCountNotUnderTcs: 0 });
  }
  if (thcIds.length === 0) return map;

  const rows = await prisma.$queryRaw<Array<{ thcId: string; underTc: number; notUnderTc: number }>>(
    Prisma.sql`
      SELECT s."thcId",
        COUNT(*) FILTER (WHERE tc."id" IS NOT NULL AND tc."thcId" = s."thcId")::int AS "underTc",
        COUNT(*) FILTER (WHERE tc."id" IS NULL OR tc."thcId" IS DISTINCT FROM s."thcId")::int AS "notUnderTc"
      FROM "Standard" s
      LEFT JOIN "TechnicalCommittee" tc ON tc."id" = s."tcId"
      WHERE s."thcId" IN (${Prisma.join(thcIds)})
      GROUP BY s."thcId"
    `,
  );

  for (const r of rows) {
    map.set(r.thcId, { standardCountUnderTcs: r.underTc, standardCountNotUnderTcs: r.notUnderTc });
  }
  return map;
}

function getCurrentAdmin(req: Request): { id: string; role: AdminRole } {
  const admin = (req as any).admin as { id?: string; role?: AdminRole } | undefined;
  if (!admin?.id || !admin?.role) throw new TcManagementControllerError(401, "Admin not authenticated", "ADMIN_AUTH_REQUIRED");
  return { id: admin.id, role: admin.role };
}

function parsePageAndLimit(q: Record<string, unknown>): { page: number; limit: number } {
  const pageRaw = q.page;
  const limitRaw = q.limit;
  const page = pageRaw == null ? 1 : Math.max(1, Math.floor(Number(pageRaw)));
  const limit = limitRaw == null ? 25 : Math.min(100, Math.max(1, Math.floor(Number(limitRaw))));
  return { page, limit };
}

/** For TC_MANAGER, only THCs they are assigned to; for other roles returns `undefined` (no extra filter). */
async function managedThcIdsForAdmin(prisma: PrismaClient, adminId: string, role: AdminRole): Promise<string[] | undefined> {
  if (role !== "TC_MANAGER") return undefined;
  const rows = await prisma.tHCManager.findMany({
    where: { adminUserId: adminId },
    select: { thcId: true },
  });
  return rows.map((r) => r.thcId);
}

/** For TC_MANAGER, returns TC ids they are assigned to; for other roles returns `undefined` (no extra filter). */
async function managedTcIdsForAdmin(prisma: PrismaClient, adminId: string, role: AdminRole): Promise<string[] | undefined> {
  if (role !== "TC_MANAGER") return undefined;
  const rows = await prisma.tCManager.findMany({
    where: { adminUserId: adminId },
    select: { tcId: true },
  });
  return rows.map((r) => r.tcId);
}

async function assertCanMutateStandardForAdmin(
  prisma: PrismaClient,
  admin: { id: string; role: AdminRole },
  standardId: string,
): Promise<void> {
  if (admin.role !== "TC_MANAGER") return;
  const managedTcIds = await managedTcIdsForAdmin(prisma, admin.id, admin.role);
  const standard = await prisma.standard.findUnique({
    where: { id: standardId },
    select: { tcId: true },
  });
  if (!standard) throw new TcManagementControllerError(404, "Standard not found", "STANDARD_NOT_FOUND");
  if (!standard.tcId || !(managedTcIds ?? []).includes(standard.tcId)) {
    throw new TcManagementControllerError(403, "Not allowed to modify this standard", "STANDARD_UPDATE_FORBIDDEN");
  }
}

async function assertTcAccessibleForAdmin(
  prisma: PrismaClient,
  admin: { id: string; role: AdminRole },
  tcId: string,
): Promise<{ id: string; code: string; name: string; thcId: string }> {
  const managedThcIds = await managedThcIdsForAdmin(prisma, admin.id, admin.role);
  const managedTcIds = await managedTcIdsForAdmin(prisma, admin.id, admin.role);

  const tc = await prisma.technicalCommittee.findUnique({
    where: { id: tcId },
    select: { id: true, code: true, name: true, thcId: true },
  });
  if (!tc) throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");
  if (managedTcIds !== undefined && !managedTcIds.includes(tc.id)) {
    throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");
  }
  if (managedTcIds === undefined && managedThcIds !== undefined && !managedThcIds.includes(tc.thcId)) {
    throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");
  }
  return tc;
}

type StandardCreateTxInput = {
  arsNumber: string;
  titleEn: string;
  titleFr?: string | null;
  titleAr?: string | null;
  titlePt?: string | null;
  category: string;
  status: string;
  year: number;
  thcId: string;
  tcId: string | null;
  version: string | null;
  hsMappings: Array<{ hsCode: string; isPrimary: boolean }>;
  requestedIsVerified: boolean;
};

function generateDraftArsNumber(year: number): string {
  const safeYear = Number.isFinite(year) ? Math.trunc(year) : new Date().getUTCFullYear();
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `UNDER-DEVELOPMENT-${safeYear}-${ts}-${rand}`;
}

async function standardCreateTransaction(tx: Prisma.TransactionClient, admin: { id: string }, input: StandardCreateTxInput) {
  const verificationStatusVerified: VerificationStatus = "VERIFIED";
  const verificationStatusInReview: VerificationStatus = "IN_REVIEW";

  const hsCodes = [...new Set(input.hsMappings.map((m) => m.hsCode))];
  const primaryHsCode = (() => {
    const provided = input.hsMappings.find((m) => m.isPrimary);
    if (provided?.hsCode) return provided.hsCode;
    return hsCodes[0] ?? null;
  })();

  const isVerified = input.requestedIsVerified && hsCodes.length > 0;

  const standard = await tx.standard.create({
    data: {
      arsNumber: input.arsNumber,
      titleEn: input.titleEn,
      titleFr: input.titleFr ?? null,
      titleAr: input.titleAr ?? null,
      titlePt: input.titlePt ?? null,
      category: input.category as any,
      status: input.status as any,
      year: input.year,
      thcId: input.thcId,
      tcId: input.tcId,
      version: input.version,
      isVerified,
      verifiedById: isVerified ? admin.id : null,
      verifiedAt: isVerified ? new Date() : null,
    },
    include: {
      thc: true,
      tc: true,
    },
  });

  if (hsCodes.length === 0) {
    return standard;
  }

  const now = new Date();

  const activeTariffs = await tx.tariffLine.findMany({
    where: { hsCode: { in: hsCodes }, isActive: true },
    select: { hsCode: true },
  });
  const activeSet = new Set(activeTariffs.map((t) => t.hsCode));
  const missing = hsCodes.filter((c) => !activeSet.has(c));
  if (missing.length) {
    throw new TcManagementControllerError(
      404,
      "Some HS codes were not found in the active tariff table",
      "HS_CODES_NOT_FOUND",
      { missing },
    );
  }

  for (const m of input.hsMappings) {
    const isPrimary = primaryHsCode != null ? m.hsCode === primaryHsCode : false;

    const existing = await tx.standardHSMapping.findFirst({
      where: { standardId: standard.id, hsCode: m.hsCode, validTo: null },
      select: { id: true },
    });

    if (existing) {
      await tx.standardHSMapping.update({
        where: { id: existing.id },
        data: {
          isPrimary,
          isVerified,
          verifiedAt: isVerified ? now : null,
          verifiedById: isVerified ? admin.id : null,
          verificationStatus: isVerified ? verificationStatusVerified : verificationStatusInReview,
        },
      });

      if (isVerified) {
        await tx.standardMappingVerification.upsert({
          where: { mappingId: existing.id },
          create: {
            mappingId: existing.id,
            verifierId: admin.id,
            status: verificationStatusVerified,
            verifiedAt: now,
          },
          update: {
            verifierId: admin.id,
            status: verificationStatusVerified,
            verifiedAt: now,
          },
        });
      }
    } else {
      const mapping = await tx.standardHSMapping.create({
        data: {
          standardId: standard.id,
          hsCode: m.hsCode,
          isPrimary,
          validFrom: now,
          validTo: null,
          isVerified,
          verifiedAt: isVerified ? now : null,
          verifiedById: isVerified ? admin.id : null,
          verificationStatus: isVerified ? verificationStatusVerified : verificationStatusInReview,
        },
        select: { id: true },
      });

      if (isVerified) {
        await tx.standardMappingVerification.create({
          data: {
            mappingId: mapping.id,
            verifierId: admin.id,
            status: verificationStatusVerified,
            verifiedAt: now,
          },
        });
      }
    }
  }

  const activeMappings = await tx.standardHSMapping.findMany({
    where: { standardId: standard.id, validTo: null },
    select: { isVerified: true },
  });
  const allVerified = activeMappings.length > 0 && activeMappings.every((m) => m.isVerified);

  return tx.standard.update({
    where: { id: standard.id },
    data: {
      isVerified: allVerified,
      verifiedById: allVerified ? admin.id : null,
      verifiedAt: allVerified ? now : null,
    },
    include: {
      thc: true,
      tc: true,
    },
  });
}

/** Stable internal keys (used after header normalization). */
const CSV_FIELD_KEYS = [
  "arsNumber",
  "titleEn",
  "titleFr",
  "titleAr",
  "titlePt",
  "category",
  "year",
  "status",
  "version",
  "hsCodes",
  "primaryHsCode",
  "markVerified",
] as const;

type CsvFieldKey = (typeof CSV_FIELD_KEYS)[number];

/** User-visible column titles in the CSV template and export. */
const CSV_HEADER_LABEL: Record<CsvFieldKey, string> = {
  arsNumber: "ARS number",
  titleEn: "English title",
  titleFr: "French title",
  titleAr: "Arabic title",
  titlePt: "Portuguese title",
  category: "Category",
  year: "Year",
  status: "Status",
  version: "Version",
  hsCodes: "HS codes",
  primaryHsCode: "Primary HS code",
  markVerified: "Mark verified",
};

const CSV_HEADER_ROW = CSV_FIELD_KEYS.map((k) => CSV_HEADER_LABEL[k]);

function normalizeCsvHeader(h: string): string {
  const raw = h.replace(/^\uFEFF/, "").trim();
  const t = raw.toLowerCase();
  const aliases: Record<string, CsvFieldKey> = {
    // User-friendly headers
    "ars number": "arsNumber",
    "english title": "titleEn",
    "french title": "titleFr",
    "arabic title": "titleAr",
    "portuguese title": "titlePt",
    "hs codes": "hsCodes",
    "primary hs code": "primaryHsCode",
    "mark verified": "markVerified",
    category: "category",
    year: "year",
    status: "status",
    version: "version",
    // Legacy / technical headers (still accepted)
    arsnumber: "arsNumber",
    ars_number: "arsNumber",
    ars: "arsNumber",
    "ars #": "arsNumber",
    titleen: "titleEn",
    title_en: "titleEn",
    title: "titleEn",
    titlefr: "titleFr",
    title_fr: "titleFr",
    titlear: "titleAr",
    title_ar: "titleAr",
    titlept: "titlePt",
    title_pt: "titlePt",
    hs_codes: "hsCodes",
    hscodes: "hsCodes",
    hs: "hsCodes",
    primary_hs_code: "primaryHsCode",
    primaryhscode: "primaryHsCode",
    primary: "primaryHsCode",
    mark_verified: "markVerified",
    markverified: "markVerified",
    verified: "markVerified",
    is_verified: "markVerified",
  };
  if (aliases[t]) return aliases[t];
  if (CSV_FIELD_KEYS.includes(raw as CsvFieldKey)) return raw;
  return raw;
}

function splitHsCodesCell(raw: string): string[] {
  const s = String(raw ?? "").trim();
  if (!s) return [];
  return [
    ...new Set(
      s
        .split(/[|;,\n]+/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}

function normalizeHsCodeCsvValue(raw: string): string {
  return String(raw ?? "").replace(/\D/g, "").slice(0, 8);
}

function buildStandardsCsvInstructionBlock(): string {
  const lines = [
    "# ARSO bulk standards import — lines starting with # are instructions only (ignored on import).",
    "# Scope: One technical committee per file. The TC is chosen in the admin when you import; THC and TC IDs are not in this sheet.",
    "# Column header row: must appear exactly once below this block (same spelling as the template).",
    "#",
    "# Category (required): exactly one of these values (copy spelling):",
    "#   Products_Goods | Services | Tests_Analysis_Sampling | Codes_Glossaries_Units",
    "#",
    "# Status (optional; default UNDER_DEVELOPMENT):",
    "#   UNDER_DEVELOPMENT | APPROVED_PUBLISHED",
    "# ARS number:",
    "#   Required for APPROVED_PUBLISHED.",
    "#   Optional for UNDER_DEVELOPMENT (system auto-generates an under-development ARS if empty).",
    "#",
    "# Mark verified (optional; true/false/yes/no):",
    "#   Only meaningful when HS codes are listed. HS codes must exist as active lines in the tariff table.",
    "#   If you request verified but codes are missing or invalid, the row may fail or not verify.",
    "#",
    "# HS codes (optional): for Products / Goods you can map tariff lines.",
    "#   Multiple codes: separate with | or ; or comma — example: 0101.21.00|0101.29.00|0101.30.00",
    "#",
    "# Primary HS code (optional): must match one of the HS codes in the same row.",
    "#   Leave blank to treat the first HS code in the list as primary.",
    "#",
    "# Year: whole number between 1900 and 2200.",
  ];
  return lines.join("\n");
}

function buildStandardsCsvTemplate(): string {
  const header = serializeCsvRow([...CSV_HEADER_ROW]);
  const example = serializeCsvRow([
    "ARS-EXAMPLE-001",
    "Example standard title (English)",
    "",
    "",
    "",
    "Products_Goods",
    String(new Date().getUTCFullYear()),
    "UNDER_DEVELOPMENT",
    "",
    "0101.21.00|0101.29.00",
    "0101.21.00",
    "false",
  ]);
  return `\uFEFF${buildStandardsCsvInstructionBlock()}\n${header}\n${example}\n`;
}

const STANDARD_CATEGORY_SET = new Set(["Products_Goods", "Services", "Tests_Analysis_Sampling", "Codes_Glossaries_Units"]);

function extractCsvDataSection(text: string): {
  headerRow: string[];
  dataRows: Array<{ line: number; cells: string[] }>;
} {
  const table = parseCsv(text);
  if (table.length === 0) {
    throw new TcManagementControllerError(400, "CSV is empty", "CSV_EMPTY");
  }
  let start = 0;
  while (start < table.length) {
    const row = table[start]!;
    const first = String(row[0] ?? "").replace(/^\uFEFF/, "").trim();
    if (row.every((c) => !String(c).trim()) || first.startsWith("#")) {
      start++;
      continue;
    }
    break;
  }
  if (start >= table.length) {
    throw new TcManagementControllerError(400, "CSV has no header row", "CSV_NO_HEADER");
  }
  const headerRow = table[start]!.map(normalizeCsvHeader);
  const dataRows: Array<{ line: number; cells: string[] }> = [];
  for (let r = start + 1; r < table.length; r++) {
    const cells = table[r]!;
    if (cells.every((c) => !String(c).trim())) continue;
    if (String(cells[0] ?? "").trim().startsWith("#")) continue;
    dataRows.push({ line: r + 1, cells });
  }
  return { headerRow, dataRows };
}

function makeGetterFromCells(cells: string[], headerRow: string[]): (name: CsvFieldKey) => string {
  const colIndex = (name: CsvFieldKey) => headerRow.indexOf(name);
  return (name: CsvFieldKey) => {
    const i = colIndex(name);
    return i < 0 ? "" : String(cells[i] ?? "").trim();
  };
}

function makeGetterFromFields(fields: Partial<Record<CsvFieldKey, string>>): (name: CsvFieldKey) => string {
  return (name: CsvFieldKey) => String(fields[name] ?? "").trim();
}

function fieldsFromGetter(get: (name: CsvFieldKey) => string): Record<CsvFieldKey, string> {
  const o = {} as Record<CsvFieldKey, string>;
  for (const k of CSV_FIELD_KEYS) {
    o[k] = get(k);
  }
  return o;
}

function validateCsvRowFields(get: (name: CsvFieldKey) => string): { errors: string[]; input: StandardCreateTxInput | null } {
  const arsNumber = get("arsNumber");
  const titleEn = get("titleEn");
  if (!arsNumber && !titleEn) {
    return { errors: [], input: null };
  }

  const errors: string[] = [];
  if (!titleEn) errors.push(`Missing "${CSV_HEADER_LABEL.titleEn}"`);

  const category = get("category");
  if (!category) errors.push(`Missing "${CSV_HEADER_LABEL.category}"`);
  else if (!STANDARD_CATEGORY_SET.has(category)) {
    errors.push(
      `Invalid "${CSV_HEADER_LABEL.category}" — use Products_Goods, Services, Tests_Analysis_Sampling, or Codes_Glossaries_Units`,
    );
  }

  const yearRaw = get("year");
  const year = Number(yearRaw);
  if (!yearRaw || !Number.isFinite(year) || year < 1900 || year > 2200) {
    errors.push(`Invalid or missing "${CSV_HEADER_LABEL.year}" (whole number 1900–2200)`);
  }

  let status = get("status") || "UNDER_DEVELOPMENT";
  if (status !== "APPROVED_PUBLISHED" && status !== "UNDER_DEVELOPMENT") {
    errors.push(`Invalid "${CSV_HEADER_LABEL.status}" — use UNDER_DEVELOPMENT or APPROVED_PUBLISHED`);
  }
  const normalizedArsNumber = arsNumber || (status === "UNDER_DEVELOPMENT" ? generateDraftArsNumber(year) : "");
  if (!normalizedArsNumber) errors.push(`Missing "${CSV_HEADER_LABEL.arsNumber}"`);

  const mvRaw = get("markVerified");
  if (mvRaw && parseOptionalBoolean(mvRaw) === undefined) {
    errors.push(`Invalid "${CSV_HEADER_LABEL.markVerified}" — use true, false, yes, or no`);
  }

  const hsCodesRaw = splitHsCodesCell(get("hsCodes"));
  const hsCodesDedup: string[] = [];
  const seenHsNormalized = new Set<string>();
  for (const code of hsCodesRaw) {
    const normalized = normalizeHsCodeCsvValue(code);
    if (!normalized || seenHsNormalized.has(normalized)) continue;
    seenHsNormalized.add(normalized);
    hsCodesDedup.push(code);
  }
  const hsCodes = hsCodesDedup;
  const primaryHsCode = get("primaryHsCode") || "";
  const markVerified = parseOptionalBoolean(get("markVerified")) ?? false;

  const primaryHsCodeNormalized = normalizeHsCodeCsvValue(primaryHsCode);
  if (primaryHsCode && hsCodes.length > 0 && !seenHsNormalized.has(primaryHsCodeNormalized)) {
    errors.push(
      `"${CSV_HEADER_LABEL.primaryHsCode}" must be one of the "${CSV_HEADER_LABEL.hsCodes}" values in this row`,
    );
  }

  if (errors.length) {
    return { errors, input: null };
  }

  const versionRaw = get("version");
  const version = versionRaw ? versionRaw : null;
  const primaryMatchedHsCode =
    primaryHsCodeNormalized && hsCodes.length > 0
      ? hsCodes.find((code) => normalizeHsCodeCsvValue(code) === primaryHsCodeNormalized) ?? ""
      : "";
  const hsMappings = hsCodes.map((code) => ({
    hsCode: code,
    isPrimary: primaryMatchedHsCode ? normalizeHsCodeCsvValue(code) === normalizeHsCodeCsvValue(primaryMatchedHsCode) : false,
  }));
  if (!primaryMatchedHsCode && hsMappings.length > 0) {
    hsMappings[0] = { hsCode: hsMappings[0]!.hsCode, isPrimary: true };
  }

  return {
    errors: [],
    input: {
      arsNumber: normalizedArsNumber,
      titleEn,
      titleFr: get("titleFr") || null,
      titleAr: get("titleAr") || null,
      titlePt: get("titlePt") || null,
      category: category!,
      status,
      year,
      thcId: "",
      tcId: null,
      version,
      hsMappings,
      requestedIsVerified: markVerified,
    },
  };
}

function parseStandardsCsvForImport(text: string): StandardCreateTxInput[] {
  const { headerRow, dataRows } = extractCsvDataSection(text);
  const out: StandardCreateTxInput[] = [];
  for (const { line, cells } of dataRows) {
    const get = makeGetterFromCells(cells, headerRow);
    const { errors, input } = validateCsvRowFields(get);
    if (input === null && errors.length === 0) continue;
    if (!input || errors.length) {
      throw new TcManagementControllerError(400, `Line ${line}: ${errors.join("; ")}`, "CSV_ROW_INVALID", { line, errors });
    }
    out.push(input);
  }
  if (out.length === 0) {
    throw new TcManagementControllerError(400, "No data rows in CSV", "CSV_NO_ROWS");
  }
  return out;
}

function parseStandardsCsvForPreview(text: string): {
  rows: Array<{ line: number; fields: Record<CsvFieldKey, string>; errors: string[] }>;
} {
  const { headerRow, dataRows } = extractCsvDataSection(text);
  const rows: Array<{ line: number; fields: Record<CsvFieldKey, string>; errors: string[] }> = [];
  for (const { line, cells } of dataRows) {
    const get = makeGetterFromCells(cells, headerRow);
    const { errors, input } = validateCsvRowFields(get);
    if (input === null && errors.length === 0) continue;
    rows.push({
      line,
      fields: fieldsFromGetter(get),
      errors,
    });
  }
  return { rows };
}

export function createTcManagementController(deps: ControllerDeps): Router {
  const router = express.Router();

  // ---------------------------------------------------------------------------
  // THCs
  // ---------------------------------------------------------------------------

  router.get(
    "/thcs",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{}, {}, {}, { includeStats?: string }>, res, next) => {
      try {
        const includeStats = parseOptionalBoolean(req.query.includeStats);
        const admin = getCurrentAdmin(req);
        const managedIds = await managedThcIdsForAdmin(deps.prisma, admin.id, admin.role);
        const thcWhere = managedIds === undefined ? {} : { id: { in: managedIds } };

        // Basic list with counts.
        const thcs = await deps.prisma.tHC.findMany({
          where: thcWhere,
          orderBy: { code: "asc" },
          include: {
            _count: { select: { technicalCommittees: true, standards: true } },
          },
        });

        const assignmentByThc = await standardTcAssignmentCountsByThc(
          deps.prisma,
          thcs.map((t) => t.id),
        );

        // verificationProgress uses Standard.isVerified.
        const progressByThc = new Map<string, Awaited<ReturnType<typeof computeVerificationProgress>>>();
        await Promise.all(
          thcs.map(async (t) => {
            if (includeStats === false) {
              progressByThc.set(t.id, { verifiedStandards: 0, totalStandards: t._count.standards, percent: 0 });
              return;
            }
            const p = await computeVerificationProgress(deps.prisma, t.id);
            progressByThc.set(t.id, p);
          }),
        );

        const result = thcs.map((t) => {
          const verificationProgress = progressByThc.get(t.id)!;
          const assign = assignmentByThc.get(t.id)!;
          return {
            id: t.id,
            code: t.code,
            name: t.name,
            color: t.color ?? null,
            description: t.description ?? null,
            tcCode: t.tcCode ?? null,
            tcName: t.tcName ?? null,
            tcCount: t._count.technicalCommittees,
            standardCount: t._count.standards,
            standardCountUnderTcs: assign.standardCountUnderTcs,
            standardCountNotUnderTcs: assign.standardCountNotUnderTcs,
            verificationProgress,
          };
        });

        return res.json(result);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/thcs",
    requireRole(["SUPER_ADMIN"]),
    async (
      req: Request<{}, {}, { code?: string; name?: string; color?: string | null; description?: string | null; tcCode?: string | null; tcName?: string | null }>,
      res,
      next,
    ) => {
      try {
        const body = req.body ?? {};
        const code = asString(body.code);
        const name = asString(body.name);
        const color = body.color ?? null;
        const description = body.description == null ? null : asString(body.description) || null;
        const tcCode = body.tcCode == null ? null : asString(body.tcCode) || null;
        const tcName = body.tcName == null ? null : asString(body.tcName) || null;

        if (!code) throw new TcManagementControllerError(400, "Missing code", "THC_CODE_MISSING");
        if (!name) throw new TcManagementControllerError(400, "Missing name", "THC_NAME_MISSING");

        const created = await deps.prisma.tHC.create({
          data: { code, name, color: color ?? null, description, tcCode, tcName },
          select: { id: true, code: true, name: true, color: true, description: true, tcCode: true, tcName: true },
        });

        return res.status(201).json(created);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get(
    "/thcs/:id",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ id: string }, {}, {}, { includeStats?: string }>, res, next) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "THC_ID_MISSING");
        const includeStats = parseOptionalBoolean(req.query.includeStats);

        const admin = getCurrentAdmin(req);
        const managedIds = await managedThcIdsForAdmin(deps.prisma, admin.id, admin.role);
        if (managedIds !== undefined && !managedIds.includes(id)) {
          throw new TcManagementControllerError(404, "THC not found", "THC_NOT_FOUND");
        }

        const t = await deps.prisma.tHC.findUnique({
          where: { id },
          include: { _count: { select: { technicalCommittees: true, standards: true } } },
        });
        if (!t) throw new TcManagementControllerError(404, "THC not found", "THC_NOT_FOUND");

        const verificationProgress =
          includeStats === false
            ? { verifiedStandards: 0, totalStandards: t._count.standards, percent: 0 }
            : await computeVerificationProgress(deps.prisma, t.id);

        const assign = (await standardTcAssignmentCountsByThc(deps.prisma, [t.id])).get(t.id)!;

        return res.json({
          id: t.id,
          code: t.code,
          name: t.name,
          color: t.color ?? null,
          description: t.description ?? null,
          tcCode: t.tcCode ?? null,
          tcName: t.tcName ?? null,
          tcCount: t._count.technicalCommittees,
          standardCount: t._count.standards,
          standardCountUnderTcs: assign.standardCountUnderTcs,
          standardCountNotUnderTcs: assign.standardCountNotUnderTcs,
          verificationProgress,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.put(
    "/thcs/:id",
    requireRole(["SUPER_ADMIN"]),
    async (
      req: Request<
        { id: string },
        {},
        { code?: string; name?: string; color?: string | null; description?: string | null; tcCode?: string | null; tcName?: string | null }
      >,
      res,
      next,
    ) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "THC_ID_MISSING");

        const body = req.body ?? {};
        const update: Partial<Pick<THC, "code" | "name" | "color" | "description" | "tcCode" | "tcName">> = {};
        if (body.code !== undefined) update.code = asString(body.code);
        if (body.name !== undefined) update.name = asString(body.name);
        if (body.color !== undefined) update.color = body.color ?? null;
        if (body.description !== undefined) update.description = body.description == null ? null : asString(body.description) || null;
        if (body.tcCode !== undefined) update.tcCode = body.tcCode == null ? null : asString(body.tcCode) || null;
        if (body.tcName !== undefined) update.tcName = body.tcName == null ? null : asString(body.tcName) || null;

        const updated = await deps.prisma.tHC.update({
          where: { id },
          data: update as any,
          select: { id: true, code: true, name: true, color: true, description: true, tcCode: true, tcName: true },
        });

        return res.json(updated);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.delete(
    "/thcs/:id",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ id: string }>, res, next) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "THC_ID_MISSING");

        const [tcCount, stdCount] = await Promise.all([
          deps.prisma.technicalCommittee.count({ where: { thcId: id } }),
          deps.prisma.standard.count({ where: { thcId: id } }),
        ]);
        if (tcCount > 0 || stdCount > 0) {
          throw new TcManagementControllerError(
            409,
            "Cannot delete THC while technical committees or standards are still linked. Remove or reassign them first.",
            "THC_NOT_EMPTY",
            { tcCount, stdCount },
          );
        }

        await deps.prisma.tHC.delete({ where: { id } });
        return res.json({ ok: true });
      } catch (e) {
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Standards (basic create/edit for admin)
  // ---------------------------------------------------------------------------

  router.post(
    "/standards",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (
      req: Request<
        {},
        {},
        {
          arsNumber?: string;
          titleEn?: string;
          category?: string;
          status?: string;
          year?: number;
          thcId?: string;
          tcId?: string | null;
          version?: string | null;
          isVerified?: boolean;
          hsMappings?:
            | Array<{
                hsCode?: string;
                isPrimary?: boolean;
                hsHeading?: string;
              }>
            | undefined;
        }
      >,
      res,
      next,
    ) => {
      try {
        const body = req.body ?? {};
        const arsNumber = asString(body.arsNumber);
        const titleEn = asString(body.titleEn);
        const category = asString(body.category);
        const status = asString(body.status || "UNDER_DEVELOPMENT");
        const thcId = asString(body.thcId);
        const tcIdRaw = body.tcId == null ? null : asString(body.tcId);
        const version = body.version == null ? null : asString(body.version);
        const year = Number(body.year);
        const requestedIsVerified = typeof body.isVerified === "boolean" ? body.isVerified : false;

        const hsMappingsRaw = Array.isArray(body.hsMappings) ? body.hsMappings : [];
        const hsMappings = hsMappingsRaw
          .map((m) => ({
            hsCode: asString(m.hsCode),
            isPrimary: Boolean(m.isPrimary),
          }))
          .filter((m) => m.hsCode);

        const admin = getCurrentAdmin(req);
        const managedTcIds = await managedTcIdsForAdmin(deps.prisma, admin.id, admin.role);

        const normalizedArsNumber = arsNumber || (status === "UNDER_DEVELOPMENT" ? generateDraftArsNumber(year) : "");

        if (!normalizedArsNumber) {
          throw new TcManagementControllerError(400, "Missing arsNumber", "STANDARD_ARS_MISSING");
        }
        if (!titleEn) throw new TcManagementControllerError(400, "Missing titleEn", "STANDARD_TITLE_MISSING");
        if (!category) throw new TcManagementControllerError(400, "Missing category", "STANDARD_CATEGORY_MISSING");
        if (status !== "APPROVED_PUBLISHED" && status !== "UNDER_DEVELOPMENT") {
          throw new TcManagementControllerError(400, "Invalid status", "STANDARD_STATUS_INVALID");
        }
        if (!Number.isFinite(year) || year < 1900 || year > 2200) throw new TcManagementControllerError(400, "Invalid year", "STANDARD_YEAR_INVALID");
        if (!thcId) throw new TcManagementControllerError(400, "Missing thcId", "STANDARD_THC_MISSING");
        if (admin.role === "TC_MANAGER") {
          if (!tcIdRaw) {
            throw new TcManagementControllerError(400, "TC managers must provide tcId", "STANDARD_TC_REQUIRED");
          }
          const tc = await deps.prisma.technicalCommittee.findUnique({
            where: { id: tcIdRaw },
            select: { id: true, thcId: true },
          });
          if (!tc) throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");
          if (tc.thcId !== thcId) {
            throw new TcManagementControllerError(400, "tcId does not belong to thcId", "TC_THC_MISMATCH");
          }
          if (!(managedTcIds ?? []).includes(tc.id)) {
            throw new TcManagementControllerError(403, "Not allowed to create standards for this TC", "STANDARD_CREATE_FORBIDDEN");
          }
        }

        const created = await deps.prisma.$transaction(async (tx) => {
          return standardCreateTransaction(tx, admin, {
            arsNumber: normalizedArsNumber,
            titleEn,
            titleFr: null,
            titleAr: null,
            titlePt: null,
            category,
            status,
            year,
            thcId,
            tcId: tcIdRaw || null,
            version,
            hsMappings,
            requestedIsVerified,
          });
        });

        return res.status(201).json(created);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get(
    "/standards/:id",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ id: string }>, res, next) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "STANDARD_ID_MISSING");

        const standard = await deps.prisma.standard.findUnique({
          where: { id },
          include: {
            thc: true,
            tc: true,
            hsMappings: {
              where: { validTo: null },
              orderBy: [{ isPrimary: "desc" }, { validFrom: "desc" }],
              include: {
                tariffLine: true,
              },
            },
          },
        });
        if (!standard) throw new TcManagementControllerError(404, "Standard not found", "STANDARD_NOT_FOUND");
        return res.json(standard);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get(
    "/standards",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (
      req: Request<
        {},
        {},
        {},
        {
          search?: string;
          thcId?: string;
          tcId?: string;
          category?: string;
          status?: string;
          page?: string;
          limit?: string;
          /** When true: only `Products_Goods` standards with no active HS mapping (`validTo` is null on none). */
          productNoActiveHsMapping?: string;
        }
      >,
      res,
      next,
    ) => {
      try {
        const search = req.query.search ? asString(req.query.search) : "";
        const thcId = req.query.thcId ? asString(req.query.thcId) : "";
        const tcId = req.query.tcId ? asString(req.query.tcId) : "";
        const category = req.query.category ? asString(req.query.category) : "";
        const status = req.query.status ? asString(req.query.status) : "";
        const page = Math.max(1, Number(req.query.page ?? 1) || 1);
        const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
        const productNoActiveHsMapping = parseOptionalBoolean(req.query.productNoActiveHsMapping) === true;

        const and: Prisma.StandardWhereInput[] = [];
        if (thcId) and.push({ thcId });
        if (tcId) and.push({ tcId });
        if (productNoActiveHsMapping) {
          and.push({ category: "Products_Goods" });
          and.push({
            hsMappings: {
              none: { validTo: null },
            },
          });
        } else if (category) {
          and.push({ category: category as Prisma.EnumStandardCategoryFilter });
        }
        if (status) and.push({ status: status as Prisma.EnumStandardStatusFilter });
        if (search) {
          and.push({
            OR: [
              { arsNumber: { contains: search, mode: "insensitive" } },
              { titleEn: { contains: search, mode: "insensitive" } },
            ],
          });
        }

        const where: Prisma.StandardWhereInput = and.length > 0 ? { AND: and } : {};

        const [total, items] = await Promise.all([
          deps.prisma.standard.count({ where }),
          deps.prisma.standard.findMany({
            where,
            orderBy: [{ year: "desc" }, { arsNumber: "asc" }],
            skip: (page - 1) * limit,
            take: limit,
            include: {
              thc: true,
              tc: true,
              hsMappings: {
                where: { validTo: null },
                select: {
                  isVerified: true,
                  isPrimary: true,
                  hsCode: true,
                  tariffLine: { select: { heading: true } },
                },
              },
            },
          }),
        ]);

        return res.json({
          total,
          page,
          limit,
          items,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Tariff picker helpers (active tariff headings + HS codes)
  // ---------------------------------------------------------------------------

  router.get("/tariff/headings", requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]), async (_req, res, next) => {
    try {
      // Preferred source: TariffHeading (4-digit heading descriptions), joined with active TariffLine usage.
      // Fallback: derive from active TariffLine if TariffHeading table isn't available (e.g. before migration applied).
      try {
        const active = await deps.prisma.tariffLine.findMany({
          where: { isActive: true },
          select: { headingDigits: true, heading: true, hsCode: true },
        });

        const digitsSet = new Set<string>();
        for (const r of active) {
          const d = (r.headingDigits ?? "").trim() || normalizeHsHeading(r.heading ?? r.hsCode);
          if (d) digitsSet.add(d);
        }
        const digits = [...digitsSet];
        if (digits.length === 0) return res.json([]);

        const headingRows = await (deps.prisma as any).tariffHeading.findMany({
          where: { digits: { in: digits } },
          select: { digits: true, displayCode: true, description: true },
        });

        const byDigits = new Map<string, { heading: string; description: string | null }>();
        for (const h of headingRows) {
          byDigits.set(String(h.digits), { heading: String(h.displayCode), description: h.description ? String(h.description) : null });
        }

        const out = digits
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
          .map((d) => {
            const found = byDigits.get(d);
            return found ?? { heading: formatHsHeading(d), description: null };
          });

        return res.json(out);
      } catch {
        const rows = await deps.prisma.tariffLine.findMany({
          where: { isActive: true },
          select: { heading: true, hsCode: true, description: true },
        });

        const byHeading = new Map<string, { headingDigits: string; heading: string; description: string | null }>();
        for (const r of rows) {
          const headingDigits = normalizeHsHeading(r.heading ?? r.hsCode);
          if (!headingDigits) continue;
          const heading = formatHsHeading(headingDigits);
          const desc = r.description ? String(r.description) : null;

          const prev = byHeading.get(headingDigits);
          if (!prev) {
            byHeading.set(headingDigits, { headingDigits, heading, description: desc });
            continue;
          }

          const candidateIsHeadingRow = hsDigitsLen(r.hsCode) === 4;
          const prevIsHeadingRow = prev.description != null;

          if (prev.description == null && desc != null) {
            byHeading.set(headingDigits, { headingDigits, heading, description: desc });
          } else if (candidateIsHeadingRow && desc != null && (!prevIsHeadingRow || prev.description == null)) {
            byHeading.set(headingDigits, { headingDigits, heading, description: desc });
          }
        }

        const headings = [...byHeading.values()]
          .sort((a, b) => a.headingDigits.localeCompare(b.headingDigits, undefined, { numeric: true, sensitivity: "base" }))
          .map((x) => ({ heading: x.heading, description: x.description }));

        return res.json(headings);
      }
    } catch (e) {
      return next(e);
    }
  });

  router.get(
    "/tariff/lines",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{}, {}, {}, { heading?: string }>, res, next) => {
      try {
        const headingRaw = asString(req.query.heading);
        const heading = normalizeHsHeading(headingRaw);
        if (!heading) throw new TcManagementControllerError(400, "Missing or invalid heading", "HSHEADING_MISSING_OR_INVALID");

        const rows = await deps.prisma.tariffLine.findMany({
          where: { isActive: true },
          select: { hsCode: true, heading: true, description: true },
        });

        const filtered = rows
          .map((r) => ({
            hsCode: r.hsCode,
            description: r.description ?? null,
            normalizedHeading: normalizeHsHeading(r.heading ?? r.hsCode),
            digitsLen: hsDigitsLen(r.hsCode),
          }))
          .filter((r) => r.normalizedHeading === heading)
          .filter((r) => r.digitsLen === 8) // tariff lines are 8 digits (display may include dots)
          .map(({ hsCode, description }) => ({ hsCode, description }));

        filtered.sort((a, b) => a.hsCode.localeCompare(b.hsCode, undefined, { numeric: true, sensitivity: "base" }));
        return res.json(filtered);
      } catch (e) {
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // HS mapping CRUD
  // ---------------------------------------------------------------------------

  router.patch(
    "/standards/:id/hs-mappings/:mappingId",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (
      req: Request<
        { id: string; mappingId: string },
        {},
        {
          isPrimary?: boolean;
          isVerified?: boolean;
        }
      >,
      res,
      next,
    ) => {
      try {
        const standardId = asString(req.params.id);
        const mappingId = asString(req.params.mappingId);
        if (!standardId) throw new TcManagementControllerError(400, "Missing standard id", "STANDARD_ID_MISSING");
        if (!mappingId) throw new TcManagementControllerError(400, "Missing mapping id", "MAPPING_ID_MISSING");

        const admin = getCurrentAdmin(req);
        await assertCanMutateStandardForAdmin(deps.prisma, admin, standardId);
        const now = new Date();
        const nextIsPrimary = typeof req.body?.isPrimary === "boolean" ? req.body.isPrimary : undefined;
        const nextIsVerified = typeof req.body?.isVerified === "boolean" ? req.body.isVerified : undefined;

        const updated = await deps.prisma.$transaction(async (tx) => {
          const mapping = await tx.standardHSMapping.findFirst({
            where: { id: mappingId, standardId, validTo: null },
            select: { id: true, standardId: true },
          });
          if (!mapping) throw new TcManagementControllerError(404, "Mapping not found", "MAPPING_NOT_FOUND");

          if (nextIsPrimary === true) {
            // Ensure only one active primary mapping.
            await tx.standardHSMapping.updateMany({
              where: { standardId, validTo: null },
              data: { isPrimary: false },
            });
          }

          const verificationStatusVerified: VerificationStatus = "VERIFIED";
          const verificationStatusInReview: VerificationStatus = "IN_REVIEW";

          const row = await tx.standardHSMapping.update({
            where: { id: mappingId },
            data: {
              ...(nextIsPrimary != null ? { isPrimary: nextIsPrimary } : {}),
              ...(nextIsVerified != null
                ? {
                    isVerified: nextIsVerified,
                    verifiedAt: nextIsVerified ? now : null,
                    verifiedById: nextIsVerified ? admin.id : null,
                    verificationStatus: nextIsVerified ? verificationStatusVerified : verificationStatusInReview,
                  }
                : {}),
            },
            include: { tariffLine: true },
          });

          const activeMappings = await tx.standardHSMapping.findMany({
            where: { standardId, validTo: null },
            select: { isVerified: true },
          });
          const allVerified = activeMappings.length > 0 && activeMappings.every((m) => m.isVerified);

          await tx.standard.update({
            where: { id: standardId },
            data: {
              isVerified: allVerified,
              verifiedById: allVerified ? admin.id : null,
              verifiedAt: allVerified ? now : null,
            },
          });

          return row;
        });

        return res.json(updated);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.delete(
    "/standards/:id/hs-mappings/:mappingId",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ id: string; mappingId: string }>, res, next) => {
      try {
        const standardId = asString(req.params.id);
        const mappingId = asString(req.params.mappingId);
        if (!standardId) throw new TcManagementControllerError(400, "Missing standard id", "STANDARD_ID_MISSING");
        if (!mappingId) throw new TcManagementControllerError(400, "Missing mapping id", "MAPPING_ID_MISSING");

        const admin = getCurrentAdmin(req);
        await assertCanMutateStandardForAdmin(deps.prisma, admin, standardId);
        const now = new Date();

        const result = await deps.prisma.$transaction(async (tx) => {
          const mapping = await tx.standardHSMapping.findFirst({
            where: { id: mappingId, standardId, validTo: null },
            select: { id: true, isPrimary: true },
          });
          if (!mapping) throw new TcManagementControllerError(404, "Mapping not found", "MAPPING_NOT_FOUND");

          await tx.standardHSMapping.update({
            where: { id: mappingId },
            data: { validTo: now, isPrimary: false },
          });

          const remaining = await tx.standardHSMapping.findMany({
            where: { standardId, validTo: null },
            orderBy: [{ isPrimary: "desc" }, { validFrom: "desc" }],
            select: { id: true, isPrimary: true, isVerified: true },
          });

          if (mapping.isPrimary && remaining.length > 0 && !remaining.some((m) => m.isPrimary)) {
            await tx.standardHSMapping.update({ where: { id: remaining[0]!.id }, data: { isPrimary: true } });
          }

          const allVerified = remaining.length > 0 && remaining.every((m) => m.isVerified);
          await tx.standard.update({
            where: { id: standardId },
            data: {
              isVerified: allVerified,
              verifiedById: allVerified ? admin.id : null,
              verifiedAt: allVerified ? now : null,
            },
          });

          return { ok: true };
        });

        return res.json(result);
      } catch (e) {
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // HS mapping creation (append more HS codes to a standard)
  // ---------------------------------------------------------------------------

  router.post(
    "/standards/:id/hs-mappings",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (
      req: Request<
        { id: string },
        {},
        {
          hsMappings?: Array<{
            hsCode?: string;
            isPrimary?: boolean;
            hsHeading?: string;
          }>;
          isVerified?: boolean;
        }
      >,
      res,
      next,
    ) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "STANDARD_ID_MISSING");

        const admin = getCurrentAdmin(req);
        await assertCanMutateStandardForAdmin(deps.prisma, admin, id);
        const now = new Date();
        const mappingIsVerified = typeof req.body?.isVerified === "boolean" ? req.body.isVerified : false;

        const standard = await deps.prisma.standard.findUnique({
          where: { id },
          select: { id: true, category: true },
        });
        if (!standard) throw new TcManagementControllerError(404, "Standard not found", "STANDARD_NOT_FOUND");
        if (standard.category !== "Products_Goods") {
          throw new TcManagementControllerError(400, "HS mappings are only applicable to Products / Goods standards", "HS_MAPPINGS_NOT_APPLICABLE");
        }

        const rawMappings = Array.isArray(req.body?.hsMappings) ? req.body!.hsMappings : [];
        const mappings = rawMappings
          .map((m) => ({ hsCode: asString(m.hsCode), isPrimary: Boolean(m.isPrimary) }))
          .filter((m) => m.hsCode);

        const hsCodes = [...new Set(mappings.map((m) => m.hsCode))];
        if (hsCodes.length === 0) throw new TcManagementControllerError(400, "At least one hsCode is required", "HS_MAPPINGS_EMPTY");

        const primaryHsCode = (() => {
          const provided = mappings.find((m) => m.isPrimary);
          return provided?.hsCode ?? hsCodes[0] ?? null;
        })();

        const verificationStatusVerified: VerificationStatus = "VERIFIED";
        const verificationStatusInReview: VerificationStatus = "IN_REVIEW";

        const updated = await deps.prisma.$transaction(async (tx) => {
          const standard = await tx.standard.findUnique({
            where: { id },
            select: { id: true, isVerified: true },
          });
          if (!standard) throw new TcManagementControllerError(404, "Standard not found", "STANDARD_NOT_FOUND");

          const activeTariffs = await tx.tariffLine.findMany({
            where: { hsCode: { in: hsCodes }, isActive: true },
            select: { hsCode: true },
          });
          const activeSet = new Set(activeTariffs.map((t) => t.hsCode));
          const missing = hsCodes.filter((c) => !activeSet.has(c));
          if (missing.length) {
            throw new TcManagementControllerError(
              404,
              "Some HS codes were not found in the active tariff table",
              "HS_CODES_NOT_FOUND",
              { missing },
            );
          }

          for (const m of mappings) {
            const isPrimary = primaryHsCode != null ? m.hsCode === primaryHsCode : false;
            const existing = await tx.standardHSMapping.findFirst({
              where: { standardId: id, hsCode: m.hsCode, validTo: null },
              select: { id: true },
            });

            if (existing) {
              await tx.standardHSMapping.update({
                where: { id: existing.id },
                data: {
                  isPrimary,
                  isVerified: mappingIsVerified,
                  verifiedAt: mappingIsVerified ? now : null,
                  verifiedById: mappingIsVerified ? admin.id : null,
                  verificationStatus: mappingIsVerified ? verificationStatusVerified : verificationStatusInReview,
                },
              });

              if (mappingIsVerified) {
                await tx.standardMappingVerification.upsert({
                  where: { mappingId: existing.id },
                  create: {
                    mappingId: existing.id,
                    verifierId: admin.id,
                    status: verificationStatusVerified,
                    verifiedAt: now,
                  },
                  update: {
                    verifierId: admin.id,
                    status: verificationStatusVerified,
                    verifiedAt: now,
                  },
                });
              }
            } else {
              const created = await tx.standardHSMapping.create({
                data: {
                  standardId: id,
                  hsCode: m.hsCode,
                  isPrimary,
                  validFrom: now,
                  validTo: null,
                  isVerified: mappingIsVerified,
                  verifiedAt: mappingIsVerified ? now : null,
                  verifiedById: mappingIsVerified ? admin.id : null,
                  verificationStatus: mappingIsVerified ? verificationStatusVerified : verificationStatusInReview,
                },
                select: { id: true },
              });

              if (mappingIsVerified) {
                await tx.standardMappingVerification.create({
                  data: {
                    mappingId: created.id,
                    verifierId: admin.id,
                    status: verificationStatusVerified,
                    verifiedAt: now,
                  },
                });
              }
            }
          }

          // Ensure only one primary mapping among active mappings.
          const activeMappings = await tx.standardHSMapping.findMany({
            where: { standardId: id, validTo: null },
            select: { id: true, hsCode: true },
          });
          const primary = activeMappings.find((m) => m.hsCode === primaryHsCode) ?? activeMappings[0] ?? null;
          if (primary) {
            await tx.standardHSMapping.updateMany({
              where: { standardId: id, validTo: null, id: { not: primary.id } },
              data: { isPrimary: false },
            });
            await tx.standardHSMapping.update({ where: { id: primary.id }, data: { isPrimary: true } });
          }

          // Recalculate standard verified flag from active mappings.
          const updatedMappings = await tx.standardHSMapping.findMany({
            where: { standardId: id, validTo: null },
            select: { isVerified: true },
          });
          const allVerified = updatedMappings.length > 0 && updatedMappings.every((m) => m.isVerified);

          await tx.standard.update({
            where: { id },
            data: {
              isVerified: allVerified,
              verifiedById: allVerified ? admin.id : null,
              verifiedAt: allVerified ? now : null,
            },
          });

          const standardWithMappings = await tx.standard.findUnique({
            where: { id },
            include: {
              thc: true,
              tc: true,
              hsMappings: {
                where: { validTo: null },
                orderBy: [{ isPrimary: "desc" }, { validFrom: "desc" }],
                include: { tariffLine: true },
              },
            },
          });

          if (!standardWithMappings) throw new TcManagementControllerError(404, "Standard not found", "STANDARD_NOT_FOUND");

          return standardWithMappings;
        });

        return res.json(updated);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.put(
    "/standards/:id",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (
      req: Request<
        { id: string },
        {},
        {
          arsNumber?: string;
          titleEn?: string;
          category?: string;
          status?: string;
          year?: number;
          thcId?: string;
          tcId?: string | null;
          version?: string | null;
          isVerified?: boolean;
        }
      >,
      res,
      next,
    ) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "STANDARD_ID_MISSING");
        const admin = getCurrentAdmin(req);
        await assertCanMutateStandardForAdmin(deps.prisma, admin, id);

        const body = req.body ?? {};
        const update: Record<string, unknown> = {};
        if (body.arsNumber !== undefined) update.arsNumber = asString(body.arsNumber);
        if (body.titleEn !== undefined) update.titleEn = asString(body.titleEn);
        if (body.category !== undefined) update.category = asString(body.category);
        if (body.status !== undefined) {
          const status = asString(body.status);
          if (status !== "APPROVED_PUBLISHED" && status !== "UNDER_DEVELOPMENT") {
            throw new TcManagementControllerError(400, "Invalid status", "STANDARD_STATUS_INVALID");
          }
          update.status = status;
        }
        if (body.year !== undefined) {
          const y = Number(body.year);
          if (!Number.isFinite(y) || y < 1900 || y > 2200) {
            throw new TcManagementControllerError(400, "Invalid year", "STANDARD_YEAR_INVALID");
          }
          update.year = y;
        }
        if (body.thcId !== undefined) {
          update.thcId = asString(body.thcId);
        }
        if (body.tcId !== undefined) {
          update.tcId = body.tcId == null ? null : asString(body.tcId);
        }
        if (body.version !== undefined) update.version = body.version == null ? null : asString(body.version);
        if (body.isVerified !== undefined) update.isVerified = Boolean(body.isVerified);

        const updated = await deps.prisma.standard.update({
          where: { id },
          data: update as any,
          include: {
            thc: true,
            tc: true,
          },
        });
        return res.json(updated);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.delete(
    "/standards/:id",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ id: string }>, res, next) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "STANDARD_ID_MISSING");
        const admin = getCurrentAdmin(req);
        await assertCanMutateStandardForAdmin(deps.prisma, admin, id);

        await deps.prisma.standard.delete({ where: { id } });
        return res.json({ ok: true });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
          return next(new TcManagementControllerError(404, "Standard not found", "STANDARD_NOT_FOUND"));
        }
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
          return next(new TcManagementControllerError(409, "Cannot delete standard due to related records.", "STANDARD_DELETE_CONFLICT"));
        }
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Per-TC standards CSV (template, export, import)
  // ---------------------------------------------------------------------------

  router.get(
    "/tcs/:tcId/standards-csv/template",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ tcId: string }>, res, next) => {
      try {
        const tcId = asString(req.params.tcId);
        if (!tcId) throw new TcManagementControllerError(400, "Missing tcId", "TC_ID_MISSING");
        const admin = getCurrentAdmin(req);
        const tc = await assertTcAccessibleForAdmin(deps.prisma, admin, tcId);

        const filename = `standards-template-${tc.code.replace(/[^\w.-]+/g, "_")}.csv`;
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
        return res.send(buildStandardsCsvTemplate());
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get(
    "/tcs/:tcId/standards-csv/export",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ tcId: string }>, res, next) => {
      try {
        const tcId = asString(req.params.tcId);
        if (!tcId) throw new TcManagementControllerError(400, "Missing tcId", "TC_ID_MISSING");
        const admin = getCurrentAdmin(req);
        const tc = await assertTcAccessibleForAdmin(deps.prisma, admin, tcId);

        const standards = await deps.prisma.standard.findMany({
          where: { tcId: tc.id },
          orderBy: [{ year: "desc" }, { arsNumber: "asc" }],
          include: {
            hsMappings: {
              where: { validTo: null },
              orderBy: [{ isPrimary: "desc" }, { hsCode: "asc" }],
            },
          },
        });

        const header = serializeCsvRow(["ID", ...CSV_HEADER_ROW]);
        const lines = [header];
        for (const s of standards) {
          const hsCodes = s.hsMappings.map((m) => m.hsCode);
          const primary = s.hsMappings.find((m) => m.isPrimary)?.hsCode ?? hsCodes[0] ?? "";
          const row = [
            s.id,
            s.arsNumber,
            s.titleEn,
            s.titleFr ?? "",
            s.titleAr ?? "",
            s.titlePt ?? "",
            s.category,
            String(s.year),
            s.status,
            s.version ?? "",
            hsCodes.join("|"),
            primary,
            s.isVerified ? "true" : "false",
          ];
          lines.push(serializeCsvRow(row));
        }

        const filename = `standards-export-${tc.code.replace(/[^\w.-]+/g, "_")}.csv`;
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
        const exportNote = `# Export: TC ${tc.code} — ${standards.length} standard(s). Data rows follow the header row.\n`;
        return res.send(`\uFEFF${buildStandardsCsvInstructionBlock()}\n${exportNote}${lines.join("\n")}\n`);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/tcs/:tcId/standards-csv/preview",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ tcId: string }, {}, { csv?: string }>, res, next) => {
      try {
        const tcId = asString(req.params.tcId);
        if (!tcId) throw new TcManagementControllerError(400, "Missing tcId", "TC_ID_MISSING");
        const admin = getCurrentAdmin(req);
        const tc = await assertTcAccessibleForAdmin(deps.prisma, admin, tcId);

        const csvRaw = req.body?.csv;
        const csvText = typeof csvRaw === "string" ? csvRaw : "";
        if (!csvText.trim()) {
          throw new TcManagementControllerError(400, "Missing csv body field", "CSV_BODY_MISSING");
        }

        const { rows } = parseStandardsCsvForPreview(csvText);
        return res.json({
          tc: { id: tc.id, code: tc.code, name: tc.name },
          rowCount: rows.length,
          rows,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/tcs/:tcId/standards-csv/apply",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ tcId: string }, {}, { rows?: Array<Partial<Record<CsvFieldKey, string>>> }>, res, next) => {
      try {
        const tcId = asString(req.params.tcId);
        if (!tcId) throw new TcManagementControllerError(400, "Missing tcId", "TC_ID_MISSING");
        const admin = getCurrentAdmin(req);
        const tc = await assertTcAccessibleForAdmin(deps.prisma, admin, tcId);

        const bodyRows = req.body?.rows;
        if (!Array.isArray(bodyRows) || bodyRows.length === 0) {
          throw new TcManagementControllerError(400, "No rows to apply", "CSV_APPLY_EMPTY");
        }

        const thcId = tc.thcId;
        const createdIds: string[] = [];

        await deps.prisma.$transaction(async (tx) => {
          let rowNum = 0;
          for (const raw of bodyRows) {
            rowNum++;
            const get = makeGetterFromFields(raw ?? {});
            const { errors, input } = validateCsvRowFields(get);
            if (!input || errors.length) {
              throw new TcManagementControllerError(
                400,
                `Row ${rowNum}: ${errors.join("; ") || "Invalid row"}`,
                "CSV_APPLY_ROW_INVALID",
                { rowNum, errors },
              );
            }
            try {
              const one = await standardCreateTransaction(tx, admin, {
                ...input,
                thcId,
                tcId: tc.id,
              });
              createdIds.push(one.id);
            } catch (e) {
              if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
                throw new TcManagementControllerError(
                  409,
                  `Row ${rowNum}: duplicate ARS number (already in the database)`,
                  "CSV_IMPORT_DUPLICATE_ARS",
                );
              }
              if (e instanceof TcManagementControllerError) {
                throw new TcManagementControllerError(e.status, `Row ${rowNum}: ${e.message}`, e.code, e.details);
              }
              throw e;
            }
          }
        });

        return res.status(201).json({ ok: true, created: createdIds.length, standardIds: createdIds });
      } catch (e) {
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // TCs
  // ---------------------------------------------------------------------------

  router.get(
    "/tcs",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{}, {}, {}, { thcId?: string }>, res, next) => {
      try {
        const admin = getCurrentAdmin(req);
        const managedThcIds = await managedThcIdsForAdmin(deps.prisma, admin.id, admin.role);
        const managedTcIds = await managedTcIdsForAdmin(deps.prisma, admin.id, admin.role);
        const thcIdParam = req.query.thcId ? asString(req.query.thcId) : undefined;

        let where: { id?: { in: string[] }; thcId?: string | { in: string[] } } = {};
        if (managedTcIds !== undefined) {
          where.id = { in: managedTcIds };
          if (thcIdParam) where.thcId = thcIdParam;
        } else if (managedThcIds !== undefined) {
          if (thcIdParam) {
            if (!managedThcIds.includes(thcIdParam)) {
              return res.json([]);
            }
            where = { thcId: thcIdParam };
          } else {
            where = { thcId: { in: managedThcIds } };
          }
        } else if (thcIdParam) {
          where = { thcId: thcIdParam };
        }

        const tcs = await deps.prisma.technicalCommittee.findMany({
          where,
          orderBy: { code: "asc" },
          select: {
            id: true,
            code: true,
            name: true,
            thcId: true,
            description: true,
            _count: { select: { standards: true } },
            thc: { select: { id: true, code: true, name: true } },
          },
        });

        return res.json(
          tcs.map((tc) => ({
            id: tc.id,
            code: tc.code,
            name: tc.name,
            description: tc.description ?? null,
            thcId: tc.thcId,
            thc: tc.thc,
            standardCount: tc._count.standards,
          })),
        );
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/tcs",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{}, {}, { code?: string; name?: string; description?: string | null; thcId?: string }>, res, next) => {
      try {
        const body = req.body ?? {};
        const code = asString(body.code);
        const name = asString(body.name);
        const thcId = asString(body.thcId);
        const description = body.description ?? null;

        if (!code) throw new TcManagementControllerError(400, "Missing code", "TC_CODE_MISSING");
        if (!name) throw new TcManagementControllerError(400, "Missing name", "TC_NAME_MISSING");
        if (!thcId) throw new TcManagementControllerError(400, "Missing thcId", "TC_THc_ID_MISSING");

        const created = await deps.prisma.technicalCommittee.create({
          data: { code, name, thcId, description: description ?? null },
          select: { id: true, code: true, name: true, thcId: true, description: true },
        });

        return res.status(201).json(created);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.put(
    "/tcs/:id",
    requireRole(["SUPER_ADMIN"]),
    async (
      req: Request<{ id: string }, {}, { code?: string; name?: string; description?: string | null; thcId?: string }>,
      res,
      next,
    ) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "TC_ID_MISSING");

        const body = req.body ?? {};
        const update: Partial<{ code: string; name: string; description: string | null; thcId: string }> = {};
        if (body.code !== undefined) update.code = asString(body.code);
        if (body.name !== undefined) update.name = asString(body.name);
        if (body.description !== undefined) update.description = body.description ?? null;
        if (body.thcId !== undefined) update.thcId = asString(body.thcId);

        const updated = await deps.prisma.technicalCommittee.update({
          where: { id },
          data: update as any,
          select: { id: true, code: true, name: true, thcId: true, description: true },
        });

        return res.json(updated);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.get(
    "/tcs/:id",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"]),
    async (req: Request<{ id: string }>, res, next) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "TC_ID_MISSING");

        const admin = getCurrentAdmin(req);
        const managedThcIds = await managedThcIdsForAdmin(deps.prisma, admin.id, admin.role);
        const managedTcIds = await managedTcIdsForAdmin(deps.prisma, admin.id, admin.role);

        const tc = await deps.prisma.technicalCommittee.findUnique({
          where: { id },
          include: {
            thc: { select: { id: true, code: true, name: true, color: true } },
            _count: { select: { standards: true } },
          },
        });
        if (!tc) throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");
        if (managedTcIds !== undefined && !managedTcIds.includes(tc.id)) {
          throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");
        }
        if (managedTcIds === undefined && managedThcIds !== undefined && !managedThcIds.includes(tc.thcId)) {
          throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");
        }

        return res.json({
          id: tc.id,
          code: tc.code,
          name: tc.name,
          description: tc.description ?? null,
          thcId: tc.thcId,
          thc: tc.thc,
          standardCount: tc._count.standards,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  router.delete(
    "/tcs/:id",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ id: string }>, res, next) => {
      try {
        const id = asString(req.params.id);
        if (!id) throw new TcManagementControllerError(400, "Missing id", "TC_ID_MISSING");

        await deps.prisma.$transaction([
          deps.prisma.standard.updateMany({ where: { tcId: id }, data: { tcId: null } }),
          deps.prisma.technicalCommittee.delete({ where: { id } }),
        ]);

        return res.json({ ok: true });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
          return next(new TcManagementControllerError(409, "Cannot delete technical committee due to related records.", "TC_DELETE_CONFLICT"));
        }
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // TC Managers
  // ---------------------------------------------------------------------------

  router.get(
    "/tcs/:tcId/managers",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER"]),
    async (req: Request<{ tcId: string }>, res, next) => {
      try {
        const tcId = asString(req.params.tcId);
        if (!tcId) throw new TcManagementControllerError(400, "Missing tcId", "TC_ID_MISSING");

        const managers = await deps.prisma.tCManager.findMany({
          where: { tcId },
          orderBy: [{ isLead: "desc" }, { assignedAt: "asc" }],
          select: {
            adminUser: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                contactPhone: true,
                role: true,
                isActive: true,
              },
            },
            isLead: true,
            assignedAt: true,
          },
        });

        return res.json(managers);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/tcs/:tcId/managers",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ tcId: string }, {}, { adminUserId?: string; isLead?: boolean }>, res, next) => {
      try {
        const tcId = asString(req.params.tcId);
        if (!tcId) throw new TcManagementControllerError(400, "Missing tcId", "TC_ID_MISSING");

        const body = req.body ?? {};
        const adminUserId = asString(body.adminUserId);
        if (!adminUserId) throw new TcManagementControllerError(400, "Missing adminUserId", "ADMIN_USER_ID_MISSING");
        const isLead = typeof body.isLead === "boolean" ? body.isLead : false;
        const assignedBy = getCurrentAdmin(req).id;

        const manager = await deps.prisma.adminUser.findUnique({
          where: { id: adminUserId },
          select: { id: true, role: true, isActive: true },
        });
        if (!manager) throw new TcManagementControllerError(404, "Admin user not found", "ADMIN_NOT_FOUND");
        if (!manager.isActive) throw new TcManagementControllerError(401, "Admin inactive", "ADMIN_INACTIVE");
        if (manager.role !== "TC_MANAGER") throw new TcManagementControllerError(403, "Manager must be TC_MANAGER", "ADMIN_ROLE_FORBIDDEN");

        const tc = await deps.prisma.technicalCommittee.findUnique({ where: { id: tcId }, select: { id: true } });
        if (!tc) throw new TcManagementControllerError(404, "Technical committee not found", "TC_NOT_FOUND");

        const existing = await deps.prisma.tCManager.findFirst({ where: { adminUserId, tcId }, select: { id: true } });
        if (existing) throw new TcManagementControllerError(409, "Manager already assigned to TC", "ASSIGNMENT_EXISTS");

        const created = await deps.prisma.$transaction(async (tx) => {
          if (isLead) await tx.tCManager.updateMany({ where: { tcId }, data: { isLead: false } });
          return tx.tCManager.create({
            data: { adminUserId, tcId, assignedBy, isLead },
            select: { id: true, adminUserId: true, tcId: true, assignedAt: true, assignedBy: true, isLead: true },
          });
        });

        return res.status(201).json(created);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.delete(
    "/tcs/:tcId/managers/:adminUserId",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ tcId: string; adminUserId: string }>, res, next) => {
      try {
        const tcId = asString(req.params.tcId);
        const adminUserId = asString(req.params.adminUserId);
        if (!tcId) throw new TcManagementControllerError(400, "Missing tcId", "TC_ID_MISSING");
        if (!adminUserId) throw new TcManagementControllerError(400, "Missing adminUserId", "ADMIN_USER_ID_MISSING");

        const assignment = await deps.prisma.tCManager.findFirst({
          where: { adminUserId, tcId },
          select: { id: true, isLead: true },
        });
        if (!assignment) throw new TcManagementControllerError(404, "Assignment not found", "ASSIGNMENT_NOT_FOUND");

        await deps.prisma.$transaction(async (tx) => {
          await tx.tCManager.delete({ where: { id: assignment.id } });
          if (assignment.isLead) {
            const nextLead = await tx.tCManager.findFirst({
              where: { tcId },
              orderBy: { assignedAt: "asc" },
              select: { id: true },
            });
            if (nextLead) {
              await tx.tCManager.updateMany({ where: { tcId }, data: { isLead: false } });
              await tx.tCManager.update({ where: { id: nextLead.id }, data: { isLead: true } });
            }
          }
        });

        return res.json({ ok: true });
      } catch (e) {
        return next(e);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // THC Managers
  // ---------------------------------------------------------------------------

  router.get(
    "/thcs/:thcId/managers",
    requireRole(["SUPER_ADMIN", "STANDARD_MANAGER"]),
    async (req: Request<{ thcId: string }>, res, next) => {
      try {
        const thcId = asString(req.params.thcId);
        if (!thcId) throw new TcManagementControllerError(400, "Missing thcId", "THC_ID_MISSING");

        // If THC doesn't exist, Prisma will return empty managers; callers can handle it.
        const managers = await deps.prisma.tHCManager.findMany({
          where: { thcId },
          orderBy: [{ isLead: "desc" }, { assignedAt: "asc" }],
          select: {
            adminUser: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                contactPhone: true,
                role: true,
                isActive: true,
              },
            },
            isLead: true,
            assignedAt: true,
          },
        });

        return res.json(
          managers.map((m) => ({
            adminUser: m.adminUser,
            isLead: m.isLead,
            assignedAt: m.assignedAt,
          })),
        );
      } catch (e) {
        return next(e);
      }
    },
  );

  router.post(
    "/thcs/:thcId/managers",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ thcId: string }, {}, { adminUserId?: string; isLead?: boolean }>, res, next) => {
      try {
        const thcId = asString(req.params.thcId);
        if (!thcId) throw new TcManagementControllerError(400, "Missing thcId", "THC_ID_MISSING");

        const body = req.body ?? {};
        const adminUserId = asString(body.adminUserId);
        if (!adminUserId) throw new TcManagementControllerError(400, "Missing adminUserId", "ADMIN_USER_ID_MISSING");

        const { id: assignedBy } = getCurrentAdmin(req);
        const isLead = typeof body.isLead === "boolean" ? body.isLead : false;

        const assignment = await deps.thcManagerService.assignManagerToTHC(adminUserId, thcId, assignedBy, isLead);
        return res.status(201).json(assignment);
      } catch (e) {
        return next(e);
      }
    },
  );

  router.delete(
    "/thcs/:thcId/managers/:adminUserId",
    requireRole(["SUPER_ADMIN"]),
    async (req: Request<{ thcId: string; adminUserId: string }>, res, next) => {
      try {
        const thcId = asString(req.params.thcId);
        const adminUserId = asString(req.params.adminUserId);
        if (!thcId) throw new TcManagementControllerError(400, "Missing thcId", "THC_ID_MISSING");
        if (!adminUserId) throw new TcManagementControllerError(400, "Missing adminUserId", "ADMIN_USER_ID_MISSING");

        const { id: removedBy } = getCurrentAdmin(req);
        await deps.thcManagerService.removeManagerFromTHC(adminUserId, thcId, removedBy);
        return res.json({ ok: true });
      } catch (e) {
        return next(e);
      }
    },
  );

  return router;
}

