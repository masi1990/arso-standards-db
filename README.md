## ARSO Standards DB

ARSO Standards DB is a monorepo that contains:
- A **Next.js (App Router)** frontend for searching standards, viewing tariff mappings, generating reports, and admin screens.
- An **Express + Prisma** backend API backed by **PostgreSQL**, with in-memory caching for dashboard/token rate windows, plus **metrics**, **health checks**, **audit logging**, and **rate limiting**.

### Architecture overview

- **Frontend**: `frontend/` (Next.js 14)
  - Proxies `/api/*` to the backend via `frontend/next.config.js` rewrite.
  - Main routes: `/`, `/dashboard`, `/verify`, `/admin/login`, `/admin/dashboard`.
- **Backend**: `backend/` (Express)
  - API base: `/api/*`
  - Services: PostgreSQL (Prisma), in-process cache, Prometheus metrics.
- **Database schema**: `prisma/schema.prisma`
- **Local dev**: `docker-compose.yml` (Postgres + dev containers)
- **Kubernetes (prod)**: `k8s/production/`
- **OpenAPI**: `docs/api/openapi.yaml`
- **CI/CD**: `.github/workflows/deploy.yml`

### Prerequisites

- **Node.js**: 20+
- **Docker**: Docker Desktop / Engine (for local Postgres)
- **PostgreSQL**: 15+ (if not using Docker)

### Setup (local development)

1) Install dependencies:

```bash
npm ci
```

2) Start infrastructure + apps (dev profile):

```bash
docker compose --profile dev up --build
```

3) Open:
- Frontend: `http://localhost:8300`
- Backend: `http://localhost:8000/api/health`

### Development workflow

- **Frontend dev server**:

```bash
npm run -w @arso/frontend dev
```

- **Backend dev server**:

```bash
npm run -w @arso/backend dev
```

- **Typecheck**:

```bash
npx -y tsc -p backend/tsconfig.json --noEmit
npx -y tsc -p frontend/tsconfig.json --noEmit
```

- **Lint (frontend)**:

```bash
npm run -w frontend lint
```

### Environment variables reference

#### Backend (`backend/`)

Required:
- **`DATABASE_URL`**: Postgres connection string (Prisma).

Common:
- **`PORT`**: default `8000`
- **`FRONTEND_URL`**: used for CORS allow-list
- **`CORS_ALLOWED_ORIGINS`**: comma-separated list for CORS

Limits:
- **`JSON_BODY_LIMIT`**: e.g. `1mb`
- **`URLENCODED_BODY_LIMIT`**: e.g. `1mb`

Health:
- **`ACCEPTING_TRAFFIC`**: readiness gate (`true`/`false`)
- **`DISK_CHECK_PATH`**: filesystem path for disk check (default: process cwd)
- **`DISK_MIN_FREE_PCT`**: minimum free percentage (default: `5`)

S3 connectivity check (optional; detailed health will skip if bucket not set):
- **`S3_BUCKET`**
- **`AWS_REGION`** (or `AWS_DEFAULT_REGION`)
- **`S3_ENDPOINT`** (optional, e.g. MinIO)
- **`S3_FORCE_PATH_STYLE`** (`true`/`false`)

Rate limiting:
- **`RATE_LIMIT_ENABLED`**
- **`RATE_LIMIT_WINDOW_SECONDS`**, **`RATE_LIMIT_MAX_REQUESTS`**
- **`RATE_LIMIT_AUTH_WINDOW_SECONDS`**, **`RATE_LIMIT_AUTH_MAX_REQUESTS`**
- **`RATE_LIMIT_PREFIX`**
- **`RATE_LIMIT_TRUSTED_IPS`** (comma-separated)
- **`RL_TOKEN_REQUEST_WINDOW_SECONDS`**, **`RL_TOKEN_REQUEST_LIMIT`**
- **`RL_API_WINDOW_SECONDS`**, **`RL_API_LIMIT`**
- **`RL_REPORT_WINDOW_SECONDS`**, **`RL_REPORT_LIMIT`**
- **`RL_ADMIN_LOGIN_WINDOW_SECONDS`**, **`RL_ADMIN_LOGIN_LIMIT`**

#### Frontend (`frontend/`)

- **`NEXT_PUBLIC_API_BASE_URL`**: backend base for `/api` rewrite (default in config is `http://localhost:8000`)
- **`NEXT_PUBLIC_LOGIN_PATH`**: login path used by the auth client (default `/login`)
- **`NEXT_TELEMETRY_DISABLED`**: set to `1` in CI/prod

### Performance notes (implementation pointers)

- **Indexes**: core tables have indexes in `prisma/schema.prisma`. Add migrations after schema changes.
- **In-memory caching**: see `backend/src/lib/cache.ts` and `backend/src/lib/memoryKv.ts` for TTL-based helpers (single Node process).
- **Prisma query optimization**: prefer `select` over `include` when you don’t need full related objects.
- **N+1 prevention**: prefer `include` for relations and/or request-scoped batching with `backend/src/lib/dataloader.ts`.
- **Pagination**: cursor helpers in `backend/src/lib/pagination.ts` (use `cursor` + `skip: 1` with Prisma).
- **Compression**: backend enables `compression()` in `backend/src/server.ts`.
- **Image optimization**: use `next/image` for any future images and keep remote domains allow-listed in `frontend/next.config.js`.
- **Lazy loading & code splitting**: use dynamic imports (`next/dynamic`) for heavy components (e.g. chart/report builders).
- **Bundle analysis**: `frontend/next.config.js` supports `ANALYZE=true` (requires installing `@next/bundle-analyzer`).

### Database schema diagram (Mermaid)

```mermaid
erDiagram
  THC ||--o{ Standard : owns
  Standard ||--o{ StandardHSMapping : maps
  TariffLine ||--o{ StandardHSMapping : maps
  PublicUser ||--o{ PublicSessionToken : has
  PublicUser ||--o{ CustomReport : owns
  PublicUser ||--o{ AuditLog : logs
  AdminUser ||--o{ AuditLog : logs
  PublicSessionToken ||--o{ AuditLog : logs

  THC {
    string id
    string code
    string name
  }
  Standard {
    string id
    string arsNumber
    string titleEn
    StandardCategory category
    int year
    string thcId
  }
  TariffLine {
    string hsCode
    string heading
    decimal baseRate
    bool isActive
  }
  StandardHSMapping {
    string id
    string standardId
    string hsCode
    bool isPrimary
    datetime validFrom
    datetime validTo
  }
  PublicUser {
    string id
    string emailHash
  }
  PublicSessionToken {
    string id
    string token
    datetime expiresAt
  }
  AdminUser {
    string id
    string email
    AdminRole role
  }
  AuditLog {
    string id
    AuditAction action
    datetime timestamp
  }
  CustomReport {
    string id
    string name
    string filePath
  }
```

### API quick reference

Base URL: `/api`

- **Auth**
  - `POST /token`
  - `POST /auth/refresh`
- **Dashboard**
  - `GET /dashboard`
  - `GET /dashboard/standard/{id}`
  - `GET /dashboard/tariff/{hsCode}`
- **Reports**
  - `POST /report/generate`
  - `GET /report/{id}`
- **Health & metrics**
  - `GET /health`
  - `GET /health/ready`
  - `GET /health/live`
  - `GET /health/detailed` (admin only)
  - `GET /health/metrics`

Full spec: `docs/api/openapi.yaml`

### Testing

This repo currently focuses on type-safety and build validation.

- **Typecheck**: see commands above
- **Frontend lint**: `npm run -w frontend lint`
- If you add unit/integration tests later, wire them into `.github/workflows/deploy.yml` under the `ci` job.

### Deployment guide

#### Docker (local prod profile)

```bash
docker compose --profile prod up --build
```

#### Kubernetes (production example)

See `k8s/production/README.md` and manifests under `k8s/production/`.

#### CI/CD

Workflow: `.github/workflows/deploy.yml`
- Push to `main`: CI → build/scan/push → deploy staging
- Release: deploy production → migrations → smoke + k6 perf → rollback on failure

### Troubleshooting

- **Frontend lint prompts in CI**: ensure `frontend/.eslintrc.json` exists (it does in this repo).
- **CORS errors**: set `FRONTEND_URL` and/or `CORS_ALLOWED_ORIGINS` on the backend to match your frontend origin.
- **Dashboard cache / popular searches**: stored in-process; restarting the API clears them (no external cache).
- **Prisma migration readiness failing**: `GET /api/health/ready` checks `_prisma_migrations`; run migrations (`prisma migrate deploy` in prod).
- **Ingress routes**: `/api` must route to backend, `/` to frontend (see `k8s/production/ingress.yaml`).

### Seed instructions (standards + HS mappings)

Use this when you want to seed standards in this format:
`Standard Number, Title, Category, HS Code (EAC)`.
`HS Code (EAC)` may contain one code or multiple codes separated by commas.

Current seed logic is in `prisma/seed.ts` and targets `ARSO/TC 01` by default.
If your goal is to load standards per Technical Committee, use the workflow below:
- standards are parsed by `parseTc01MetrologyStandards(...)`
- category labels are normalized by `normalizeCategoryHeader(...)`
- HS mappings are read from `tc01HsMappingSeeds`

#### 1) Prepare your source block

- Keep one standard per line (English rows are enough for `titleEn`).
- Group rows under category headers exactly as expected by the parser.
- Use `N/A` when a standard has no HS mapping.

Accepted category headers and enum mapping:
- `Products (Goods)` -> `Products_Goods`
- `Services` -> `Services`
- `Tests, analysis, sampling` -> `Tests_Analysis_Sampling`
- `Codes, glossaries, units` -> `Codes_Glossaries_Units`

Recommended row format:
`ARS 2-13:1986(E), Quantities and units of solid state physics, Codes, glossaries, units, N/A`

For products with multiple HS codes, keep them comma-separated in the HS field:
`ARS 99:2020(E), Example product title, Products (Goods), 6401.00.00,6402.00.00`

#### 2) Transform each row to seed-ready fields

From `ARS 2-13:1986(E), Quantities and units of solid state physics, Codes, glossaries, units, 6401.00.00,6402.00.00`:
- `arsNumber`: `ARS 2-13:1986`
- `year`: `1986`
- `titleEn`: `Quantities and units of solid state physics`
- `category`: `Codes_Glossaries_Units`
- `hsCodes`: `["6401.00.00", "6402.00.00"]`

HS normalization rules:
- `N/A` -> do not add an entry in `tc01HsMappingSeeds`
- `6401.00.00,6402.00.00` -> split by comma and trim each code
- first HS code becomes `isPrimary=true`; remaining are `isPrimary=false`

#### 3) Best way to seed per Technical Committee

Recommended pattern (scales better than editing one hardcoded committee each time):

1. Keep one input block per committee:
   - `tc01MetrologyRaw`
   - `tc02Raw`
   - `tc03Raw`
   - etc.
2. Keep one HS mapping list per committee:
   - `tc01HsMappingSeeds`
   - `tc02HsMappingSeeds`
   - etc.
3. Process committees one by one in a small configuration loop:
   - committee code (example `ARSO/TC 02`)
   - raw standards block
   - hs mappings list
4. For each committee in the loop:
   - find committee by `code`
   - parse standards
   - upsert `Standard` with that committee `tcId` and `thcId`
   - upsert `TariffLine` and `StandardHSMapping` for non-`N/A` rows

This avoids repeatedly changing `where: { code: "ARSO/TC 01" }` and reduces mistakes.

#### 4) Minimum change approach (current file structure)

If you do not want to refactor yet, you can still seed per committee by duplicating the existing TC01 pattern:

1. Duplicate parser input + mapping structures for your target committee.
2. Replace TC lookup from `ARSO/TC 01` to your target (example `ARSO/TC 02`).
3. Repeat for each committee dataset.

Example mapping structure:

```ts
const tc01HsMappingSeeds: Tc01HsMappingSeed[] = [
  { arsNumber: "ARS 2-13:1986", hsCodes: ["6401.00.00", "6402.00.00"], unit: "unit" },
];
```

#### 5) Run seed safely

From workspace root:

```bash
npm run prisma:generate
npm exec --workspace @arso/backend prisma db seed
```

Before running, ensure `DATABASE_URL` is set in your environment or `.env`.

#### 6) Post-seed verification checklist

- Confirm seed logs show expected counters for each committee you loaded.
- Confirm standards exist with expected fields (`arsNumber`, `category`, `year`).
- Confirm `StandardHSMapping` exists only for non-`N/A` rows.
- Spot-check one standard with multiple HS codes and verify only first mapping is primary.
- Spot-check that standards are linked to the correct `tcId` / `thcId` for that committee.

Optional Prisma Studio spot-check:

```bash
npm exec --workspace @arso/backend prisma studio
```

### Contributing

See `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `SECURITY.md`.

### License

No license file is currently included. If you intend this project to be open source, add a `LICENSE` (e.g. MIT/Apache-2.0)
and update this section accordingly.

# arso-standards-db

Monorepo containing:

- **Backend**: Express + TypeScript API (port **8000**)
- **Frontend**: Next.js 14 (App Router) (port **8300**)
- **Database**: PostgreSQL + Prisma ORM

## Prerequisites

- Node.js 20+
- Docker Desktop (for Postgres)

## Quick start

1) Copy env file(s)

```bash
cp .env.example .env
cp backend/.env.example backend/.env
```

2) Start Postgres

```bash
docker compose up -d db
```

3) Install dependencies

```bash
npm install
```

4) Setup Prisma (generate client + create tables)

```bash
npm run prisma:generate
npm run prisma:migrate
```

5) Run dev servers

```bash
npm run dev
```

## Services

- **Backend**: `http://localhost:8000` (`GET /health`)
- **Frontend**: `http://localhost:8300`
- **Postgres**: `localhost:8079`

