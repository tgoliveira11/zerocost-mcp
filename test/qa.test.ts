import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSnapshot,
  coverage,
  parsePlans,
  verifySnapshot,
} from "../src/catalog.ts";

// Independent AT-QA-01 fixtures. No imports from the bundled catalog or its generator.
const version = "0.1.0";
const asOf = "2026-12-16";

function plan(key = "alpha") {
  return {
    id: `plan-${key}`,
    provider: `qa-${key}`,
    name: "QA fixture",
    capabilities: ["api"],
    regions: ["global"],
    commercial: "unknown",
    card: "unknown",
    overage: "unknown",
    trial: "unknown",
    source: {
      url: "https://example.invalid/test",
      locator: "Daily quota",
      checkedAt: "2026-12-01",
      reviewDue: "2026-12-31",
      method: "manual",
      rights: "synthetic",
      reviewer: null,
    },
    rules: [
      {
        id: `requests-${key}`,
        metric: "requests",
        limit: "100",
        unit: "count",
        window: "day",
        scope: "account",
        condition: "All account requests",
      },
    ],
  };
}

test("AT-CAT-04 retains uncertainty and exact decimal strings", () => {
  const fixture = plan();
  const [rule] = fixture.rules;
  assert.ok(rule);
  rule.limit = "9007199254740993";
  assert.deepEqual(parsePlans([fixture]), [fixture]);
});

test("AT-CAT-02 rejects missing, untrusted or inconsistent evidence", () => {
  const item = plan();
  for (const patch of [
    { locator: "" },
    { rights: undefined },
    { reviewer: undefined },
    { rights: "approved", reviewer: "self" },
    { url: "https://example.invalid.other.invalid/test" },
    { checkedAt: "2026-02-30" },
    { reviewDue: "2026-11-30" },
  ]) {
    const source = { ...item.source, ...patch };
    assert.throws(() => parsePlans([{ ...item, source }]), JSON.stringify(patch));
  }
  assert.throws(() => parsePlans([{ ...item, source: undefined }]));
});

test("AT-CAT-03 rejects duplicate identifiers and malformed rules", () => {
  const item = plan();
  const [rule] = item.rules;
  assert.ok(rule);
  assert.throws(() => parsePlans([item, item]));
  assert.throws(() => parsePlans([{ ...item, rules: [rule, rule] }]));
  for (const patch of [
    { unit: "credits-per-fortnight" },
    { condition: undefined },
    { limit: "-1" },
    { limit: "1e3" },
    { limit: 100 },
    { scope: "unbounded" },
    { window: "sometimes" },
  ]) {
    const rules = [{ ...rule, ...patch }];
    assert.throws(() => parsePlans([{ ...item, rules }]), JSON.stringify(patch));
  }
});

test("AT-CAT-01 ten distinct synthetic or pending providers cannot satisfy coverage", () => {
  const fixtures = Array.from("abcdefghij", (key) => plan(key));
  assert.equal(parsePlans(fixtures).length, 10);
  assert.equal(coverage(fixtures, asOf), false);
  const candidates = fixtures.map((item) => ({
    ...item,
    source: { ...item.source, rights: "pending", url: "https://example.org/test" },
  }));
  assert.equal(parsePlans(candidates).length, 10);
  assert.equal(coverage(candidates, asOf), false);
});

test("AT-CAT-05 mixed inputs cannot leak a pending plan into a snapshot", () => {
  const candidate = plan("beta");
  candidate.source.rights = "pending";
  candidate.source.url = "https://example.org/test";
  assert.throws(() => buildSnapshot([plan(), candidate], version));
});

test("AT-CAT-06 canonical rebuild and independent digest pin", () => {
  const original = buildSnapshot([plan()], version);
  const reordered = Object.fromEntries(Object.entries(plan()).reverse());
  const rebuilt = buildSnapshot([reordered], version);
  assert.equal(rebuilt.digest, original.digest);
  const trusted = original.digest;
  const verified = verifySnapshot(original, trusted, asOf);
  assert.equal(verified.synthetic, true);
  assert.deepEqual(verified.plans, [plan()]);

  const changed = buildSnapshot([{ ...plan(), name: "Replacement" }], version);
  assert.notEqual(changed.digest, trusted);
  assert.throws(() => verifySnapshot(changed, trusted, asOf));
  const forged = { ...changed, digest: trusted };
  assert.throws(() => verifySnapshot(forged, trusted, asOf));
  assert.throws(() => verifySnapshot({ ...original, version: "0.1.1" }, trusted, asOf));
});

test("AT-QA-01 rollback must recheck freshness against the requested date", () => {
  const snapshot = buildSnapshot([plan()], version);
  for (const date of ["2026-11-30", "2026-12-32", "2027-01-01", ""]) {
    assert.throws(() => verifySnapshot(snapshot, snapshot.digest, date), date);
  }
  assert.equal(verifySnapshot(snapshot, snapshot.digest, asOf).digest, snapshot.digest);
});
