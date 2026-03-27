## Changelog

All notable changes to this project will be documented in this file.

The format is based on **Keep a Changelog**, and this project aims to follow **Semantic Versioning** when releases are published.

### Unreleased

#### Added
- Admin login UI (`/admin/login`) with Zod validation, 2FA input, remember-me, and security notices.
- Admin dashboard UI (`/admin/dashboard`) with cards, charts, tables, and quick actions.
- Comprehensive health controller (`/api/health/*`) with Prometheus metrics.
- Audit service (`backend/src/services/audit.service.ts`) with export + retention cleanup.
- Redis sliding-window rate limiting middleware (`backend/src/middleware/rateLimit.middleware.ts`).
- Kubernetes production manifests under `k8s/production/`.
- CI/CD workflow `.github/workflows/deploy.yml` with image build/scan/push and staging/prod deploy.
- OpenAPI 3.0 spec `docs/api/openapi.yaml`.
- Project documentation files (`README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`).

