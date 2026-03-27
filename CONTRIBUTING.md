## Contributing

Thanks for considering contributing.

### Ways to contribute

- **Bug reports**: include reproduction steps, expected vs actual behavior, and logs.
- **Feature requests**: describe the problem, proposed solution, and alternatives.
- **Pull requests**: keep changes focused and include a test plan.

### Development setup

See `README.md` for local setup and workflow.

### Coding standards

- **TypeScript**: keep types explicit at module boundaries (API payloads, services).
- **Security**: never log secrets, tokens, or plaintext PII.
- **API changes**: update `docs/api/openapi.yaml` for any endpoint/schema change.

### Commit / PR expectations

- **PR description**: summary + test plan.
- **CI**: must pass typecheck and frontend lint.
- **Migrations**: include Prisma migrations when changing the schema (`prisma/schema.prisma`).

### Reporting security issues

Do not open public issues for security vulnerabilities. See `SECURITY.md`.

