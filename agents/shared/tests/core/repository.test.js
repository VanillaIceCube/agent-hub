"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { repositoryEvidenceTool } = require("../../core/tools/repository");

test("the triage tool can only read defined evidence from its caller", async t => {
  const tool = repositoryEvidenceTool("VanillaIceCube/notoli", "repo-credential");
  assert.equal(tool.parameters.safeParse({ topic: "../other" }).success, false);
  t.mock.method(global, "fetch", async (url, init) => {
    assert.equal(url, "https://api.github.com/repos/VanillaIceCube/notoli/rules/branches/main");
    assert.equal(init.method, "GET");
    return Response.json([{ type: "required_status_checks" }]);
  });
  const data = await tool.execute({ topic: "rules" });
  assert.match(JSON.stringify(data), /required_status_checks/);
  assert.doesNotMatch(JSON.stringify([data, tool]), /repo-credential/);
  assert.deepEqual(await repositoryEvidenceTool("VanillaIceCube/notoli", "").execute({ topic: "rules" }), { status: "unavailable" });
});
