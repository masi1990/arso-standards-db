## Security Policy

### Supported versions

Security updates are provided for the latest release on `main` and for tagged releases.

### Reporting a vulnerability

Please **do not** open a public issue for security vulnerabilities.

Instead:
- Use GitHub **Private Vulnerability Reporting** (recommended), or
- Contact the maintainers privately (email/secure channel used by your organization).

Include:
- A clear description of the issue and impact
- Steps to reproduce
- Affected versions/commits (if known)
- Any suggested remediation

### Security expectations (for contributors)

- Never commit secrets (API keys, DB URLs with passwords, JWT secrets, encryption keys).
- Prefer **HTTP-only cookies** for admin sessions; avoid storing admin tokens in local storage.
- Ensure rate limiting and audit logging remain intact for auth and admin flows.

