# Offline G1 review and activation

The checkout ships with an empty [admission list](../../data/admissions.json) and no active release pin. The default local tools serve synthetic examples. A failed active release check returns an error. It never silently switches to examples.

## Private preparation

1. Place manually sourced pending plans in the ignored private-evidence/g1-research.json file. Follow [the schema](../../src/catalog.ts) and [research policy](../data/G1-SOURCES.md). Never ingest reference-only records. Run `npm run --silent review` locally for plan digests, required field names and a preliminary gap list. This report does not verify rights or check the accuracy of claims.
2. Obtain field-level evidence for the plan, capabilities, regions, recurring status, known flags and every rule. Use the actual window and aggregation. Record time zones for calendar boundaries or explicitly document uncertainty under G1-D20. Each field needs an approved URL, locator, revision, permission link, credit, change statement and validity dates. Retain unknown flags when evidence is missing. The review expiry of the plan must be no later than its earliest field review deadline.
3. A human reviewer independent of the contributor must verify the exact normalized digest and supporting evidence. Verify authorship, organization aliases and authority outside the software. Keep the reviewed decision on an immutable, public-safe revision. Use distinct public reviewer aliases. Never include billing records, private names or credentials. A string comparison alone cannot verify identity.
4. Draft private-evidence/release-proposal.json using the [release schema](../../src/release.ts). Its four keys are version, plans, reviews and policies. Each review pairs a decision with its fields. Each policy binds one provider to providerId, organizationId, acquisition mode and exact source URLs. Run `npm run --silent review -- release` to calculate a proposed digest. This preview cannot activate a release. The [isolated test](../../test/release.test.ts) demonstrates the format with mock data.
5. Validate the complete proposed bundle independently, including actual rights, link safety, scope and date semantics. Require explicit owner publication approval before committing any real plan. A proposal digest covers canonical plans, decisions, field evidence and proposed policies. It does not replace a separate trusted authorization.

## Controlled activation and rollback

Only after authorization, review the exact source queue and independent admission list changes. Each admission extends the provider policy with approved reviewer aliases and evidenceUrls for rights and decision records. Confirm URLs and organization identity independently of the proposed bundle. Use public-safe HTTPS URLs without credentials, queries or fragments. Sources requiring query parameters need a separately reviewed canonical alternative.

After verifying both the admissions and release in a separate review, use a versioned data/release-VERSION.json file and a reviewed version and SHA-256 pin in src/release.ts. No CLI, MCP, network or environment input may supply a pin. Restart clients after a code change. Admissions and queue status are reloaded on every active request. Withdrawn authorization blocks the snapshot immediately. Restore a previous reviewed file and pin only if its evidence and permissions remain current. Never roll freshness back to the earlier date.

No hosted deployment, automatic publication, credentials, privileged CI or live collector is part of this process.

## G1-D16 owner review in chat

For agent-authored records the owner is the independent human reviewer. No second GitHub account is required. Present the precise version, digest, source links, material conditions, changes and unresolved issues in chat. A batch decision must identify an immutable manifest that maps each plan to its digest. Capture the explicit outcome, date and public alias in an English decision record without publishing private chat content. A changed digest needs a new review. An owner-authored record still requires a different reviewer.

Keep source policy, plan decisions and final publication distinct. Never infer any of these from silence or from designation of a reviewer. The owner may authorize the exact release digest separately after independent checks pass.

## Explicit limitations under G1-D19 and G1-D20

The offline report separates limitations from missing evidence. A region marker describes unresolved eligibility, automatic assignment or a metric with no geographic dimension. Document the exact scope and source for that conclusion. Never infer data residency. The reviewed field set still includes regions and each rule.

An omitted aggregation or an omitted calendar zone still stops release. Explicit pending aggregation and unknown reset time must be part of the reviewed plan digest. Even outside calendar windows, an explicit unknown reset blocks a catalog-derived balance. The source, independent decision, expiry, admission and release checks still apply. Never copy a research disposition into an admission record.
