"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const getEvidence = require("../../review/scripts/get-auto-merge-evidence");

test("only auto-merge changes need live rule and schema evidence", async () => {
  const context = { repo: { owner: "owner", repo: "app" }, payload: { pull_request: { number: 1 } } };
  const github = {
    rest: { pulls: { listFiles: "files" }, repos: { getBranchRules: "rules" } },
    paginate: async method => {
      assert.equal(method, "files");
      return [{ filename: "README.md" }];
    },
  };
  const collect = () => getEvidence({ github, context, core: { info() {} } });
  assert.equal(await collect(), undefined);

  let filename = ".github/workflows/ci-auto-merge.yml";
  github.paginate = async (method, params) => {
    if (method === "files") return [{ filename }];
    assert.equal(params.branch, "main");
    return [{ type: "required_status_checks" }];
  };
  github.graphql = async () => ({ __type: { inputFields: [] } });
  await assert.rejects(collect(), /protected auto-merge requirements/);
  filename = ".github/actions/manage-dependabot-auto-merge/parse-dependabot-metadata.js";
  github.graphql = async () => ({ __type: { inputFields: [{ name: "expectedHeadOid" }] } });
  const evidence = await collect();
  assert.deepEqual(evidence.auto_merge_input_fields, ["expectedHeadOid"]);
  assert.deepEqual(evidence.rule_types, ["required_status_checks"]);
});
