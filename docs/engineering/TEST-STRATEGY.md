# Verification strategy

Canonical acceptance test IDs in backlog map 1:1 to requirements. Each release additionally requires cross-cutting regression, security and cost gates. G1 tests cover the local prototype. Golden fixtures must be synthetic unless provider evidence is approved; record input, catalog digest, engine version, expected decision and proof. Do not let the code under test generate its own expected result without independent oracle.

| Layer | Proposed approach | Example |
|---|---|---|
| Unit | Vitest or equivalent, independent fixtures | inclusive cap =100: 99/100 pass, 101 fails; zero cap; exact decimals |
| Property | fast-check or equivalent | increase usage under monotonic upper bounds never converts fail to pass; permuted stack identical normalized result |
| Catalog | JSON Schema + semantic validator | orphan source, duplicate rule, invalid unit, expired credit, stale, conflict, unsupported region |
| Parser | golden fixtures and simulated network | 304, drift, 429 Retry-After, deletion, malformed HTML, compressed bomb, SSRF |
| Application | deterministic scenarios | daily peak unknown, shared pool sum, cross-region restriction, commercial eligibility unknown |
| Solver | exhaustive small-case independent oracle | truncated search not infeasible, stable tie-break, incompatible edges |
| Repository | malicious fixtures, sandbox and canary | no shell/process/network execution, traversal rejected, unsupported IaC unknown |
| Transport | schema contract and official MCP inspector | tool discovery/call, invalid version, origin, large payload, stable errors |
| Integration | same snapshot across CLI/MCP/REST | normalized result equality and pagination snapshot pin |
| Performance | real free-tier spike + local load tests | CPU p95/p99, bounded search, quota projection and safe shutdown |
| Release | package verification, docs examples, rollback | previous snapshot reproducible, digest mismatch fails, offline CLI works |

Every negative test must assert status and evidence rather than only HTTP success. Test unknown as first-class outcome; no false verified positives. Test cross-account aggregation, calendar UTC vs provider timezone, rolling windows, burst vs average, effective dates vs observed timestamps, qualitative restrictions and plan prerequisites. Validate date parsing, exact decimal units, overflow/size/depth, Unicode/control characters, duplicate IDs. Use seeded generators and report seeds. CI unit tests never rely on live provider pages; scheduled collector smoke tests separate and failures do not make unreviewed data live.

Release evidence: commit/hash, tool versions, command logs (redacted), requirement/test pass matrix, regression, security findings and exceptions, cost benchmark, data freshness report, independent review, owner approval. No test pass claimed at discovery stage except package-level structural checks documented separately.
