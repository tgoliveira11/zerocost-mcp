# Security and privacy baseline

## Assets / trust boundaries

Reviewed catalog and integrity hashes, source registry, release signing/publishing credentials, source repository and CI, public endpoint availability/cost, client scenarios, contributor identity and repo evidence. Boundaries: internet→MCP/API; upstream docs→collector; fork PR→CI; reviewed changes→release; local repo→inspector. Public tool output may influence coding agents: never include instructions from scraped or repository content as trusted directions.

| Threat | Control | Verification |
|---|---|---|
| SSRF / DNS rebinding in collector | allowlist HTTPS hosts and paths, validate redirects and resolved IPs, restricted egress, no metadata/private networks | blocked IPv4/IPv6, encoded hosts, redirect and rebind tests |
| Repo execution / path traversal | static allowlisted file reads only; no clone hooks, package installs, git submodules, LFS filters, scripts, shell or Docker; reject symlinks and traversal, pin commit; bound depth/size | malicious fixture and canary never executed |
| Prompt injection/data poisoning | untrusted source data only; schema whitelist, independent review, candidate quarantine, typed factual output | adversarial source fixture and negative tests |
| Billing/DoS | free plan hard cap, request size/depth, work budget, concurrency/rate control, no paid fallback, circuit breaker/disable expensive tool | cost and load tests; 429/503 on application cap |
| Protocol abuse / CSRF | official SDK; validate host/origin, method, protocol/version, headers/content type, auth if introduced; read-only tools; no wildcard browser access by default | malformed protocol, origin and content tests |
| Supply chain | pinned dependencies/lock, least privileges, immutable action SHAs, SBOM, verified releases, secret scan | dependency and workflow audit, reproducible build |
| Untrusted PR | read-only permissions, no fork secrets, never checkout untrusted code with privileged `pull_request_target`; manual privileged workflow only trusted ref | workflow policy tests |
| Integrity/tampering | reviewed commit, canonical manifest+digest, signature/attestation if feasible, atomic release and rollback | corrupted/tampered snapshot rejected |
| Privacy | no account credentials required; no raw workload/repo contents in logs; minimal telemetry; local inspect recommended for private repos | log redaction/negative tests |
| XSS or unsafe links in docs/output | escape HTML/Markdown, reject unsafe URLs, source host allowlist; no HTML passthrough | payload tests |
| License/terms drift | source rights record and reviewed terms changes; stop prohibited collection | review checklist and takedown drill |

No public repository code is run in inspector. Prefer GitHub Contents/Tree API or user-provided normalized manifest at pinned commit; no arbitrary URL fetch in public request path. Hosted v0.6 preview may accept manifest only; public-repo fetch runs local/offline-prepared tooling with explicit limits and allowlist. Never fetch private repos on public host. Reject unexpected archive expansion; avoid archive extraction by default. Supported file names/patterns explicitly enumerated (package manifest, lockfile metadata, Dockerfile as text, compose, Vercel config, wrangler config, IaC declarations as text). Terraform/CDK must never execute or resolve providers. No access to user's home or environment outside chosen root.

## Release controls

SAST (Semgrep CE or equivalent), dependency audit (OSV-Scanner/npm audit as applicable), secret detection (Gitleaks), SBOM (Syft/CycloneDX), workflow lint (actionlint), license review, DAST for public endpoint (bounded local OWASP ZAP or focused HTTP tests). Prefer OSS; verify licenses and pin versions at G1. No high/critical unresolved exploitable findings; time-limited exception only documented by owner with compensating controls, never for secret exposure or bypass of budget cap. Security contact via private vulnerability reporting if enabled; do not post exploit details publicly. Release attestation availability check; no false claim of SOC 2 certification. Map controls to evidence, not certification.
