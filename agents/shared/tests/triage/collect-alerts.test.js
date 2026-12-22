"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { collectAlerts } = require("../../triage/scripts/collect-alerts");

async function collect(feed, alerts, advisoryLookup = async (_route, params) => ({ data: { ghsa_id: params.ghsa_id, type: "reviewed" } })) {
  const github = {
    rest: { codeScanning: { listAlertsForRepo: "codeql" }, dependabot: { listAlertsForRepo: "dependabot" } },
    paginate: async () => alerts,
    request: advisoryLookup,
  };
  return collectAlerts(github, { owner: "owner", repo: "repo" }, feed);
}

function alert(number, severity, ghsa = `GHSA-${number}`) {
  return { number, html_url: `https://github.com/owner/repo/security/dependabot/${number}`,
    security_advisory: { ghsa_id: ghsa, severity, summary: "Authoritative advisory" },
    dependency: { package: { name: "example", ecosystem: "actions" }, manifest_path: ".github/workflows/ci.yml" },
  };
}

test("vulnerability feed retains every severity and authoritative source link", async () => {
  const source = ["critical", "high", "medium", "low", "unknown"].map((severity, index) => alert(index + 1, severity));
  const result = await collect("vulnerability", source);
  assert.deepEqual(result.alerts.map(value => value.severity), source.map(value => value.security_advisory.severity));
  assert.equal(result.alerts[0].url, source[0].html_url);
});

test("malware classification queries only unique advisories already affecting this repository", async () => {
  const lookedUp = [];
  const result = await collect("malware", [alert(1, "critical", "bad"), alert(2, "high", "bad"), alert(3, "medium", "ordinary")],
    async (route, params) => {
      assert.equal(route, "GET /advisories/{ghsa_id}");
      lookedUp.push(params.ghsa_id);
      return { data: { ghsa_id: params.ghsa_id, type: params.ghsa_id === "bad" ? "malware" : "reviewed" } };
    });
  assert.deepEqual(lookedUp, ["bad", "ordinary"]);
  assert.deepEqual(result.alerts.map(value => value.ref), ["dependabot:1", "dependabot:2"]);
});

test("empty malware feed does not query the global advisory corpus", async () => {
  const result = await collect("malware", [], async () => { throw new Error("Unexpected advisory lookup"); });
  assert.deepEqual(result.alerts, []);
});

test("scanner errors propagate before any group can be synchronized", async () => {
  await assert.rejects(collect("malware", [alert(1, "high")], async () => { throw new Error("API unavailable"); }), /API unavailable/);
  for (const advisory of [{ ghsa_id: "unexpected", type: "malware" }, { ghsa_id: "GHSA-1", type: "unknown" }, { ghsa_id: "GHSA-1" }]) {
    await assert.rejects(collect("malware", [alert(1, "high")], async () => ({ data: advisory })), /Cannot classify/);
  }
});

test("Dependabot alert compaction preserves the source URL used in issue links", async () => {
  const github = { rest: { dependabot: { listAlertsForRepo() {} } }, paginate: async () => [
    { number: 7, html_url: "https://example.test/advisory/7", security_advisory: { severity: "critical" } },
  ] };
  const { alerts } = await collectAlerts(github, { owner: "owner", repo: "repo" }, "vulnerability");
  assert.equal(alerts[0].url, "https://example.test/advisory/7");
  assert.equal(alerts[0].ref, "dependabot:7");
});
