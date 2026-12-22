"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { issueAccess } = require("../../triage/scripts/issue-app");
const { allowed } = require("../../triage/scripts/issue-reader");

test("each agent must supply its own verified App identity for issue access", async t => {
  const requests = [];
  const auth = async options => {
    requests.push(options);
    return { token: "fixture" };
  };
  assert.throws(() => issueAccess(auth, ""), /identity/);
  t.mock.method(global, "fetch", async () => Response.json({ app_slug: "example-agent", id: 123 }));
  const access = issueAccess(auth, "example-agent");
  await assert.rejects(access(["other/repo"]), /scope/);
  await assert.rejects(access(allowed, "write"), /scope/);
  assert.deepEqual(requests, []);
  await access([allowed[0]]);
  assert.deepEqual(requests[1], {
    type: "installation", installationId: 123, permissions: { issues: "read" },
    repositoryNames: [allowed[0].split("/")[1]],
  });
  await assert.rejects(issueAccess(auth, "another-agent")([allowed[0]]), /Unexpected GitHub App/);
  assert.equal(requests.length, 3);
});
