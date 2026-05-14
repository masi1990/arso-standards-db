/* eslint-disable no-console */
const fs = require("fs/promises");
const path = require("path");

const PptxGenJS = require("pptxgenjs");
const { google } = require("googleapis");

const { fetchAnalyticsData } = require("./analyticsDeckData");

const API_BASE_URL = process.env.SLIDES_API_BASE_URL || "http://127.0.0.1:8000/api";
const OUTPUT_DIR = path.join(process.cwd(), "exports");
const DATE_STAMP = new Date().toISOString().slice(0, 10);
const OUTPUT_PPTX = path.join(OUTPUT_DIR, `ARSO-Analytics-${DATE_STAMP}.pptx`);

function parseArgs(argv) {
  const args = new Set(argv.slice(2));
  return {
    pptxOnly: args.has("--pptx-only"),
    googleOnly: args.has("--google-only"),
  };
}

function lines(items) {
  return items.map((item) => `- ${item}`).join("\n");
}

function addTitle(slide, title, subtitle) {
  slide.addText(title, { x: 0.6, y: 0.4, w: 12, h: 0.6, fontSize: 28, bold: true, color: "0F172A" });
  if (subtitle) {
    slide.addText(subtitle, { x: 0.6, y: 1.05, w: 12, h: 0.5, fontSize: 13, color: "475569" });
  }
}

function addBody(slide, content) {
  slide.addText(content, {
    x: 0.8,
    y: 1.8,
    w: 11.6,
    h: 5.2,
    fontSize: 18,
    color: "0F172A",
    valign: "top",
    margin: 0.08,
    breakLine: true,
  });
}

async function buildPptxDeck(model) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "ARSO Analytics Automation";
  pptx.subject = "Automated analytics slides";
  pptx.title = "ARSO Standards and HS Mapping Analytics";

  const mkSlide = (bgHex) => {
    const s = pptx.addSlide();
    s.background = { color: bgHex };
    return s;
  };

  const s1 = mkSlide("FFFFFF");
  addTitle(s1, "ARSO Standards and HS Mapping Analytics", "Approved, Under Development, and Combined Portfolio Performance");
  addBody(s1, `Generated from live DB/API data at ${model.generatedAt}`);

  const s2 = mkSlide("FFFFFF");
  addTitle(s2, "Executive Snapshot", "Current portfolio and mapping readiness");
  addBody(
    s2,
    lines([
      `Total standards: ${model.snapshot.totalStandards}`,
      `Approved standards: ${model.snapshot.approved}`,
      `Under development standards: ${model.snapshot.development}`,
      `Product standards: ${model.snapshot.productTotal}`,
      `Mapped product standards: ${model.snapshot.mappedCombined}`,
      `Overall completeness: ${model.snapshot.completeness}%`,
    ]),
  );

  const s3 = mkSlide(model.colors.approvedBg);
  addTitle(s3, "Approved Standards Performance", "Light blue section");
  addBody(
    s3,
    lines([
      `Approved total: ${model.approved.total}`,
      `Mapped: ${model.approved.mapped}`,
      `Unmapped: ${model.approved.unmapped}`,
      `Mapping rate: ${model.approved.mappedRate}%`,
      "Insight: approved standards set the strongest mapping baseline.",
    ]),
  );

  const s4 = mkSlide(model.colors.developmentBg);
  addTitle(s4, "Under Development Performance", "Light red section");
  addBody(
    s4,
    lines([
      `Under development total: ${model.development.total}`,
      `Mapped: ${model.development.mapped}`,
      `Unmapped: ${model.development.unmapped}`,
      `Mapping rate: ${model.development.mappedRate}%`,
      `Unmapped age 0-6 months: ${model.ageBuckets.zeroToSixMonths}`,
      `Unmapped age 6-12 months: ${model.ageBuckets.sixToTwelveMonths}`,
      `Unmapped age 12+ months: ${model.ageBuckets.twelveMonthsPlus}`,
    ]),
  );

  const s5 = mkSlide(model.colors.combinedBg);
  addTitle(s5, "Combined Performance", "Light green section");
  addBody(
    s5,
    lines([
      `Combined total: ${model.combined.total}`,
      `Mapped: ${model.combined.mapped}`,
      `Unmapped: ${model.combined.unmapped}`,
      `Completeness: ${model.combined.mappedRate}%`,
      `Success gap (approved - development): ${model.comparison.mappingSuccessGap} pp`,
      `Pipeline ratio (development/approved): ${model.comparison.pipelineRatio ?? "N/A"}`,
    ]),
  );

  const s6 = mkSlide("FFFFFF");
  addTitle(s6, "Tariff Coverage Impact", "8-digit and 4-digit reach");
  addBody(
    s6,
    lines([
      `Tariff lines total: ${model.tariff.linesTotal}`,
      `Covered tariff lines (combined): ${model.tariff.distinctCoveredLinesCombined}`,
      `Tariff line coverage (combined): ${model.tariff.coverageCombined}%`,
      `Tariff lines uncovered: ${model.tariff.uncoveredLines}`,
      `Tariff headings total: ${model.tariff.headingsTotal}`,
      `Covered headings (combined): ${model.tariff.distinctCoveredHeadingsCombined}`,
      `Coverage approved: ${model.tariff.coverageApproved}% | development: ${model.tariff.coverageDevelopment}%`,
    ]),
  );

  const s7 = mkSlide("FFFFFF");
  addTitle(s7, "Category Mix", "Distribution across standards categories");
  addBody(s7, lines(model.categoryMix.map((row) => `${row.label}: ${row.count} (${row.percent}%)`)));

  const s8 = mkSlide("FFFFFF");
  addTitle(s8, "Top Technical Committees", "Largest standard volumes");
  addBody(s8, lines(model.topTc));

  const s9 = mkSlide("FFFFFF");
  addTitle(s9, "High-Link HS Codes", "Mapping concentration by status");
  addBody(
    s9,
    `Approved:\n${lines(model.topHsApproved)}\n\nUnder development:\n${lines(model.topHsDevelopment)}`,
  );

  const s10 = mkSlide("FFFFFF");
  addTitle(s10, "90-Day Recommendations", "Execution priorities");
  addBody(
    s10,
    lines([
      `Prioritize ${model.development.unmapped} under-development unmapped standards.`,
      "Run mapping sprints in top 5 technical committees.",
      "Increase coverage breadth by targeting uncovered tariff lines.",
      "Track weekly approved/development/combined mapping KPIs.",
    ]),
  );

  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await pptx.writeFile({ fileName: OUTPUT_PPTX });
  return OUTPUT_PPTX;
}

function textRequests(slideId, title, body) {
  return [
    {
      createShape: {
        objectId: `${slideId}_title`,
        shapeType: "TEXT_BOX",
        elementProperties: {
          pageObjectId: slideId,
          size: { width: { magnitude: 700, unit: "PT" }, height: { magnitude: 50, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: 40, translateY: 20, unit: "PT" },
        },
      },
    },
    { insertText: { objectId: `${slideId}_title`, text: title } },
    {
      createShape: {
        objectId: `${slideId}_body`,
        shapeType: "TEXT_BOX",
        elementProperties: {
          pageObjectId: slideId,
          size: { width: { magnitude: 700, unit: "PT" }, height: { magnitude: 360, unit: "PT" } },
          transform: { scaleX: 1, scaleY: 1, translateX: 50, translateY: 90, unit: "PT" },
        },
      },
    },
    { insertText: { objectId: `${slideId}_body`, text: body } },
  ];
}

async function buildGoogleSlidesDeck(model) {
  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyFile) {
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS is missing. Set it to your service-account JSON path.");
  }

  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes: ["https://www.googleapis.com/auth/presentations", "https://www.googleapis.com/auth/drive"],
  });
  const slides = google.slides({ version: "v1", auth });
  const drive = google.drive({ version: "v3", auth });

  let presentationId = process.env.GOOGLE_SLIDES_PRESENTATION_ID;
  if (!presentationId) {
    const created = await slides.presentations.create({
      requestBody: { title: `ARSO Analytics Auto Deck (${DATE_STAMP})` },
    });
    presentationId = created.data.presentationId;
  }

  const requests = [];
  const addSlide = (id, title, body) => {
    requests.push({ createSlide: { objectId: id, slideLayoutReference: { predefinedLayout: "BLANK" } } });
    requests.push(...textRequests(id, title, body));
  };

  addSlide("s1_exec", "Executive Snapshot", lines([
    `Generated: ${model.generatedAt}`,
    `Total standards: ${model.snapshot.totalStandards}`,
    `Approved: ${model.snapshot.approved}`,
    `Under development: ${model.snapshot.development}`,
    `Product completeness: ${model.snapshot.completeness}%`,
  ]));
  addSlide("s2_approved", "Approved (Light Blue Theme)", lines([
    `Total: ${model.approved.total}`,
    `Mapped: ${model.approved.mapped}`,
    `Unmapped: ${model.approved.unmapped}`,
    `Mapping rate: ${model.approved.mappedRate}%`,
  ]));
  addSlide("s3_development", "Under Development (Light Red Theme)", lines([
    `Total: ${model.development.total}`,
    `Mapped: ${model.development.mapped}`,
    `Unmapped: ${model.development.unmapped}`,
    `Mapping rate: ${model.development.mappedRate}%`,
  ]));
  addSlide("s4_combined", "Combined (Light Green Theme)", lines([
    `Total: ${model.combined.total}`,
    `Mapped: ${model.combined.mapped}`,
    `Unmapped: ${model.combined.unmapped}`,
    `Success gap: ${model.comparison.mappingSuccessGap} pp`,
  ]));
  addSlide("s5_tariff", "Tariff Coverage", lines([
    `Tariff lines total: ${model.tariff.linesTotal}`,
    `Covered lines: ${model.tariff.distinctCoveredLinesCombined}`,
    `Coverage: ${model.tariff.coverageCombined}%`,
    `Uncovered lines: ${model.tariff.uncoveredLines}`,
  ]));

  await slides.presentations.batchUpdate({
    presentationId,
    requestBody: { requests },
  });

  const shareEmail = process.env.GOOGLE_SLIDES_SHARE_WITH;
  if (shareEmail) {
    await drive.permissions.create({
      fileId: presentationId,
      requestBody: { type: "user", role: "writer", emailAddress: shareEmail },
      sendNotificationEmail: false,
    });
  }

  return `https://docs.google.com/presentation/d/${presentationId}/edit`;
}

async function main() {
  const { pptxOnly, googleOnly } = parseArgs(process.argv);
  const runPptx = !googleOnly;
  const runGoogle = !pptxOnly;

  const model = await fetchAnalyticsData(API_BASE_URL);
  console.log(`Loaded analytics snapshot from ${API_BASE_URL}`);

  if (runPptx) {
    const pptxPath = await buildPptxDeck(model);
    console.log(`PPTX exported: ${pptxPath}`);
  }

  if (runGoogle) {
    const deckUrl = await buildGoogleSlidesDeck(model);
    console.log(`Google Slides ready: ${deckUrl}`);
  }
}

main().catch((error) => {
  console.error("Failed to generate analytics slides.");
  console.error(error?.message || error);
  process.exit(1);
});
