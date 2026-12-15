"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { alertDomain, alertPriority } = require("../../triage/scripts/alert-planning");

test("alert domains favor the most affected paths and break ties by severity", () => {
  const frontend = { manifest: "frontend/package-lock.json", severity: "critical" };
  const backend = { location: "./backend/apps/core/views.py", severity: "medium" };
  assert.equal(alertDomain([backend, frontend, backend]), "Backend");
  assert.equal(alertDomain([backend, frontend]), "Frontend");
  assert.equal(alertDomain([frontend, backend]), "Frontend");
  assert.equal(alertDomain([{}, frontend]), "Frontend");
  assert.equal(alertDomain([{ location: ".github/workflows/ci.yml" }, { manifest: "gateway/compose.yml" }]), "Cloud");
});

test("CodeQL rule levels break a domain tie regardless of alert order", () => {
  for (const [higher, lower] of [["error", "warning"], ["warning", "note"]]) {
    const frontend = { location: "frontend/form.ts", severity: higher };
    const backend = { location: "backend/views.py", severity: lower };
    assert.equal(alertDomain([frontend, backend], "macromapper"), "Frontend");
    assert.equal(alertDomain([backend, frontend], "macromapper"), "Frontend");
  }
});

test("unknown paths use ecosystem evidence or a stable repository fallback", () => {
  assert.equal(alertDomain([{ manifest: "package-lock.json" }], "notoli"), "Frontend");
  assert.equal(alertDomain([{ ecosystem: "pip" }], "macromapper"), "Backend");
  assert.equal(alertDomain([{ ecosystem: "github-actions" }], "fullstack-template"), "Cloud");
  assert.equal(alertDomain([{}], "notoli"), "Backend");
  assert.equal(alertDomain([{ ecosystem: "npm" }], "infrastructure"), "Cloud");
  const frontend = { location: "frontend/page.ts" };
  const backend = { location: "backend/views.py" };
  assert.equal(alertDomain([frontend, backend], "notoli"), "Backend");
  assert.equal(alertDomain([backend, frontend], "notoli"), "Backend");
});

test("critical and high alerts receive incident priority while medium/low vulnerabilities remain backlog work", () => {
  assert.deepEqual(alertPriority("vulnerability", [{ severity: "medium" }, { severity: "critical" }]), { level: "P0", urgent: true });
  assert.deepEqual(alertPriority("vulnerability", [{ severity: "high" }]), { level: "P1", urgent: true });
  assert.deepEqual(alertPriority("vulnerability", [{ severity: "unknown" }]), { level: "P1", urgent: true });
  assert.deepEqual(alertPriority("vulnerability", [{ severity: "low" }, { severity: "medium" }]), { level: "P2", urgent: false });
  assert.deepEqual(alertPriority("malware", [{ severity: "low" }]), { level: "P1", urgent: false });
});
