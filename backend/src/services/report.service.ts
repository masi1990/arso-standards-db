import { randomBytes } from "node:crypto";

import type { PrismaClient } from "@prisma/client";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Chart, type ChartConfiguration, registerables } from "chart.js";
import {
  PDFDocument,
  rgb,
  StandardFonts,
  degrees,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type { RedisClientType } from "redis";

Chart.register(...registerables);

export type GenerateReportParams = {
  standardIds: string[];
  userId?: string;
  sessionId?: string;
  format: string;
  includeGraphs: boolean;
  ipAddress: string;
};

export type GenerateReportResult = {
  report: {
    id: string;
    name: string;
    filePath: string;
    expiresAt: Date | null;
    downloadCount: number;
    createdAt: Date;
  };
  signedUrl: string;
};

type ServiceDeps = {
  prisma: PrismaClient;
  redis?: RedisClientType;
  s3?: S3Client;
};

class ReportServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ReportServiceError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new ReportServiceError(500, `Missing required environment variable: ${name}`, "CONFIG_MISSING");
  return v;
}

function toBool(v: unknown, fallback = false): boolean {
  if (v == null) return fallback;
  const s = String(v).trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return fallback;
}

function safeName(input: string): string {
  return input.replace(/[^\w\s\-().]/g, "").trim().slice(0, 120) || "ARSO Report";
}

function reportTtlSeconds(): number | undefined {
  const v = process.env.REPORT_TTL_SECONDS;
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

async function fetchImageBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new ReportServiceError(502, "Failed to fetch logo image", "LOGO_FETCH_FAILED", { url });
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

function formatTimestamp(d: Date): string {
  return d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "Z");
}

function yearlyRatesAsPoints(yearlyRates: unknown): Array<{ year: number; rate: number }> {
  if (!yearlyRates || typeof yearlyRates !== "object") return [];
  const entries = Object.entries(yearlyRates as Record<string, unknown>)
    .map(([k, v]) => ({ year: Number(k), rate: typeof v === "number" ? v : Number(v) }))
    .filter((x) => Number.isFinite(x.year) && Number.isFinite(x.rate))
    .sort((a, b) => a.year - b.year);
  return entries;
}

export class ReportService {
  private prisma: PrismaClient;
  private redis?: RedisClientType;
  private s3: S3Client;

  constructor(deps: ServiceDeps) {
    this.prisma = deps.prisma;
    this.redis = deps.redis;
    this.s3 =
      deps.s3 ??
      new S3Client({
        region: process.env.AWS_REGION ?? requiredEnv("AWS_REGION"),
        endpoint: process.env.S3_ENDPOINT || undefined,
        forcePathStyle: toBool(process.env.S3_FORCE_PATH_STYLE, false),
        credentials: process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
          ? {
              accessKeyId: requiredEnv("AWS_ACCESS_KEY_ID"),
              secretAccessKey: requiredEnv("AWS_SECRET_ACCESS_KEY"),
            }
          : undefined,
      });
  }

  /**
   * Generate a PDF report, upload to S3, persist `CustomReport`, and return a signed URL.
   */
  async generateReport(params: GenerateReportParams): Promise<GenerateReportResult> {
    if (!params.standardIds?.length) {
      throw new ReportServiceError(400, "standardIds is required", "STANDARD_IDS_MISSING");
    }
    if (!params.ipAddress) {
      throw new ReportServiceError(400, "ipAddress is required", "IP_MISSING");
    }
    if (params.format && params.format.toLowerCase() !== "pdf") {
      throw new ReportServiceError(400, "Only PDF format is supported", "FORMAT_UNSUPPORTED", { format: params.format });
    }

    const startedAt = process.hrtime.bigint();

    const standards = await this.prisma.standard.findMany({
      where: { id: { in: params.standardIds } },
      include: {
        thc: true,
        hsMappings: {
          orderBy: [{ isPrimary: "desc" }, { validFrom: "desc" }],
          include: { tariffLine: true },
        },
        supersededBy: true,
        supersedes: true,
      },
    });

    if (!standards.length) {
      throw new ReportServiceError(404, "No standards found for the given ids", "STANDARDS_NOT_FOUND");
    }

    const user = params.userId
      ? await this.prisma.publicUser.findUnique({ where: { id: params.userId } })
      : null;
    const session = params.sessionId
      ? await this.prisma.publicSessionToken.findUnique({ where: { id: params.sessionId } })
      : null;

    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

    const pageSize: [number, number] = [595.28, 841.89]; // A4
    const margin = 48;

    const logoUrl = process.env.ARSO_LOGO_URL ?? "https://upload.wikimedia.org/wikipedia/commons/a/a7/React-icon.svg";
    let logoImg: PDFImage | null = null;
    try {
      const logoBytes = await fetchImageBytes(logoUrl);
      // pdf-lib determines type by decoder; try png first, fall back to jpg.
      try {
        logoImg = await pdf.embedPng(logoBytes);
      } catch {
        logoImg = await pdf.embedJpg(logoBytes);
      }
    } catch {
      // logo is optional; continue without it
      logoImg = null;
    }

    // Cover page
    {
      const page = pdf.addPage(pageSize);
      const { width, height } = page.getSize();

      const title = safeName(process.env.REPORT_TITLE ?? "ARSO Standards Report");
      const generatedAt = new Date();

      if (logoImg) {
        const w = 96;
        const h = (logoImg.height / logoImg.width) * w;
        page.drawImage(logoImg, { x: margin, y: height - margin - h, width: w, height: h, opacity: 0.95 });
      }

      page.drawText(title, { x: margin, y: height - margin - 140, size: 24, font: fontBold, color: rgb(0.1, 0.1, 0.1) });
      page.drawText(`Generated: ${formatTimestamp(generatedAt)}`, {
        x: margin,
        y: height - margin - 175,
        size: 12,
        font,
        color: rgb(0.2, 0.2, 0.2),
      });

      if (user) {
        page.drawText("User:", { x: margin, y: height - margin - 215, size: 12, font: fontBold });
        page.drawText(`User ID: ${user.id}`, { x: margin, y: height - margin - 232, size: 11, font });
      }

      if (session) {
        page.drawText("Session:", { x: margin, y: height - margin - 265, size: 12, font: fontBold });
        page.drawText(`Session ID: ${session.id}`, { x: margin, y: height - margin - 282, size: 11, font });
        page.drawText(`Expires: ${formatTimestamp(session.expiresAt)}`, {
          x: margin,
          y: height - margin - 298,
          size: 11,
          font,
        });
        page.drawText("Note: Access is limited to the session validity window.", {
          x: margin,
          y: height - margin - 322,
          size: 10,
          font,
          color: rgb(0.35, 0.35, 0.35),
        });
      }

      page.drawText(`Included standards: ${standards.length}`, {
        x: margin,
        y: margin + 24,
        size: 11,
        font,
        color: rgb(0.3, 0.3, 0.3),
      });
    }

    // Content pages
    for (const standard of standards) {
      let page = pdf.addPage(pageSize);
      const { width, height } = page.getSize();
      let cursorY = height - margin;

      // Standard header
      page.drawText(`${standard.arsNumber}`, { x: margin, y: cursorY, size: 16, font: fontBold });
      cursorY -= 22;
      page.drawText(standard.titleEn, { x: margin, y: cursorY, size: 12, font });
      cursorY -= 18;

      page.drawText(
        `Category: ${standard.category}   |   Year: ${standard.year}   |   Version: ${standard.version ?? "-"}`,
        { x: margin, y: cursorY, size: 10, font, color: rgb(0.25, 0.25, 0.25) },
      );
      cursorY -= 14;
      page.drawText(`Committee (THC): ${standard.thc.code} - ${standard.thc.name}`, {
        x: margin,
        y: cursorY,
        size: 10,
        font,
        color: rgb(0.25, 0.25, 0.25),
      });
      cursorY -= 22;

      // Mappings table
      page.drawText("HS Mappings", { x: margin, y: cursorY, size: 12, font: fontBold });
      cursorY -= 14;

      const rowH = 14;
      const col1 = margin;
      const col2 = margin + 90;
      const col3 = margin + 160;
      const col4 = margin + 430;

      page.drawText("HS Code", { x: col1, y: cursorY, size: 9, font: fontBold });
      page.drawText("Heading", { x: col2, y: cursorY, size: 9, font: fontBold });
      page.drawText("Description", { x: col3, y: cursorY, size: 9, font: fontBold });
      page.drawText("Rate", { x: col4, y: cursorY, size: 9, font: fontBold });
      cursorY -= 10;

      page.drawLine({
        start: { x: margin, y: cursorY },
        end: { x: width - margin, y: cursorY },
        thickness: 1,
        color: rgb(0.85, 0.85, 0.85),
      });
      cursorY -= 10;

      for (const mapping of standard.hsMappings) {
        if (cursorY < margin + 180) {
          page = pdf.addPage(pageSize);
          cursorY = height - margin;
        }

        const tl = mapping.tariffLine;
        const desc = (tl.description ?? "").slice(0, 56);
        const rate = tl.baseRate ? String(tl.baseRate) : "-";

        page.drawText(mapping.hsCode, { x: col1, y: cursorY, size: 9, font });
        page.drawText(tl.heading ?? "-", { x: col2, y: cursorY, size: 9, font });
        page.drawText(desc || "-", { x: col3, y: cursorY, size: 9, font });
        page.drawText(rate, { x: col4, y: cursorY, size: 9, font });
        cursorY -= rowH;
      }

      // Optional graphs
      if (params.includeGraphs) {
        const primary = standard.hsMappings.find((m) => m.isPrimary) ?? standard.hsMappings[0];
        if (primary?.tariffLine) {
          try {
            const pngBytes = await this.generateTariffGraph(primary.tariffLine);
            const img = await pdf.embedPng(pngBytes);

            if (cursorY < margin + 260) {
              page = pdf.addPage(pageSize);
              cursorY = height - margin;
            }

            page.drawText("Tariff phase-out (10-year)", { x: margin, y: cursorY, size: 12, font: fontBold });
            cursorY -= 10;
            const w = width - margin * 2;
            const h = 220;
            page.drawImage(img, { x: margin, y: cursorY - h, width: w, height: h });
            cursorY -= h + 18;
          } catch (e) {
            // Graph generation is optional; continue.
            await this.prisma.auditLog.create({
              data: {
                action: "REPORT_GENERATE",
                userId: params.userId,
                sessionTokenId: params.sessionId,
                ipAddress: params.ipAddress,
                details: {
                  warning: "graph_generation_failed",
                  standardId: standard.id,
                  cause: String(e),
                },
              },
            });
          }
        }
      }
    }

    // Watermark + footer page numbers
    const pages = pdf.getPages();
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i]!;
      this.addWatermark(page, logoImg);
      this.addFooter(page, i + 1, pages.length, font);
    }

    const pdfBytes = await pdf.save();

    // Upload to S3
    const bucket = requiredEnv("S3_REPORTS_BUCKET");
    const prefix = (process.env.S3_REPORTS_PREFIX ?? "reports/").replace(/^\/+/, "");
    const key = `${prefix}${new Date().toISOString().slice(0, 10)}/${randomBytes(10).toString("hex")}.pdf`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(pdfBytes),
        ContentType: "application/pdf",
      }),
    );

    const ttl = reportTtlSeconds();
    const expiresAt = ttl ? new Date(Date.now() + ttl * 1000) : null;

    const reportName = safeName(params.format ? `Report (${params.format})` : "ARSO Report");

    const report = await this.prisma.customReport.create({
      data: {
        name: reportName,
        userId: params.userId ?? null,
        parameters: {
          standardIds: params.standardIds,
          includeGraphs: params.includeGraphs,
          sessionId: params.sessionId ?? null,
          format: "pdf",
        },
        filePath: key,
        expiresAt,
      },
      select: {
        id: true,
        name: true,
        filePath: true,
        expiresAt: true,
        downloadCount: true,
        createdAt: true,
      },
    });

    const signedUrl = await getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: bucket, Key: report.filePath }),
      { expiresIn: Number(process.env.S3_PRESIGNED_URL_EXPIRES_SECONDS ?? 900) },
    );

    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    await this.prisma.auditLog.create({
      data: {
        action: "REPORT_GENERATE",
        userId: params.userId ?? null,
        sessionTokenId: params.sessionId ?? null,
        ipAddress: params.ipAddress,
        details: {
          reportId: report.id,
          s3Key: report.filePath,
          bytes: pdfBytes.length,
          includeGraphs: params.includeGraphs,
          durationMs,
        },
      },
    });

    return { report: { ...report, expiresAt: report.expiresAt ?? null }, signedUrl };
  }

  /**
   * Create a PNG line chart for the given tariff line's `yearlyRates`.
   * Adds a 10-year phase-out line if there are not enough points.
   */
  async generateTariffGraph(tariffLine: { hsCode: string; yearlyRates: unknown; baseRate: any }): Promise<Uint8Array> {
    // Lazy import to keep startup light and to give clearer errors if canvas fails to load.
    let createCanvas: (w: number, h: number) => any;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      createCanvas = (await import("canvas")).createCanvas;
    } catch (e) {
      throw new ReportServiceError(500, "Canvas dependency not available (needed for graphs)", "CANVAS_MISSING", {
        cause: String(e),
      });
    }

    const width = 1100;
    const height = 450;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");

    const points = yearlyRatesAsPoints(tariffLine.yearlyRates);
    const baseRate = tariffLine.baseRate ? Number(tariffLine.baseRate) : 0;
    const thisYear = new Date().getUTCFullYear();

    const labels: number[] = [];
    const values: number[] = [];

    if (points.length >= 2) {
      for (const p of points) {
        labels.push(p.year);
        values.push(p.rate);
      }
    } else {
      // Construct a synthetic 10-year linear phase-out from baseRate -> 0.
      for (let i = 0; i <= 10; i++) {
        labels.push(thisYear + i);
        const v = Math.max(0, baseRate * (1 - i / 10));
        values.push(Number(v.toFixed(4)));
      }
    }

    const config: ChartConfiguration<"line", number[], number> = {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: `HS ${tariffLine.hsCode} rate`,
            data: values,
            borderColor: "rgba(14, 165, 233, 1)",
            backgroundColor: "rgba(14, 165, 233, 0.15)",
            borderWidth: 2,
            tension: 0.25,
            pointRadius: 2,
            fill: true,
          },
        ],
      },
      options: {
        responsive: false,
        plugins: {
          legend: { display: true },
          title: { display: true, text: "Tariff rate over time (10-year view)" },
        },
        scales: {
          x: { title: { display: true, text: "Year" } },
          y: { title: { display: true, text: "Rate" } },
        },
      },
    };

    // eslint-disable-next-line no-new
    new Chart(ctx, config);

    const buf = canvas.toBuffer("image/png");
    return new Uint8Array(buf);
  }

  /**
   * Add a semi-transparent ARSO watermark.
   */
  addWatermark(page: PDFPage, logoImg: PDFImage | null): void {
    const { width, height } = page.getSize();

    // Light diagonal text watermark.
    page.drawText("ARSO", {
      x: width * 0.18,
      y: height * 0.45,
      size: 72,
      color: rgb(0.6, 0.6, 0.6),
      opacity: 0.08,
      rotate: degrees(25),
    });

    if (logoImg) {
      const w = 140;
      const h = (logoImg.height / logoImg.width) * w;
      page.drawImage(logoImg, {
        x: width - w - 40,
        y: 40,
        width: w,
        height: h,
        opacity: 0.06,
      });
    }
  }

  private addFooter(page: PDFPage, pageNumber: number, totalPages: number, font: any): void {
    const { width } = page.getSize();
    const text = `Page ${pageNumber} of ${totalPages}`;
    page.drawText(text, { x: width - 140, y: 20, size: 9, font, color: rgb(0.45, 0.45, 0.45) });
  }

  /**
   * Fetch report metadata, produce a signed S3 URL, and increment downloadCount.
   */
  async getReport(reportId: string): Promise<{ reportId: string; signedUrl: string; expiresAt: Date | null }> {
    if (!reportId) throw new ReportServiceError(400, "Missing reportId", "REPORT_ID_MISSING");

    const report = await this.prisma.customReport.findUnique({
      where: { id: reportId },
      select: { id: true, filePath: true, expiresAt: true },
    });
    if (!report) throw new ReportServiceError(404, "Report not found", "REPORT_NOT_FOUND");
    if (report.expiresAt && report.expiresAt.getTime() <= Date.now()) {
      throw new ReportServiceError(410, "Report expired", "REPORT_EXPIRED");
    }

    const bucket = requiredEnv("S3_REPORTS_BUCKET");
    const signedUrl = await getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: bucket, Key: report.filePath }),
      { expiresIn: Number(process.env.S3_PRESIGNED_URL_EXPIRES_SECONDS ?? 900) },
    );

    await this.prisma.customReport.update({
      where: { id: report.id },
      data: { downloadCount: { increment: 1 } },
    });

    return { reportId: report.id, signedUrl, expiresAt: report.expiresAt ?? null };
  }
}

