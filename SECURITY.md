# Security

Please report vulnerabilities privately to the repository owner rather than in a public issue. Include steps to reproduce; expect a reply within a week.

How the app defends itself is described in [docs/threat-model.md](docs/threat-model.md). Hardening in short: signed session cookies, CSRF tokens, CSP with nonces, rate limiting, schema validation on every input, no runtime dependencies, and a non-root read-only container.
