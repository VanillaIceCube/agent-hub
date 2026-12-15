"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../shared/tests/fixtures/temporary-directory");
const getEvidence = require("../../review/scripts/get-auto-merge-evidence");

test("only auto-merge changes need live rule and schema evidence", async t => {
  const dir = temporaryDirectory(t);
  const file = path.join(dir, "auto-merge-api-evidence.json");
  const context = { repo: { owner: "owner", repo: "app" }, payload: { pull_request: { number: 1 } } };
  const github = {
    rest: { pulls: { listFiles: "files" }, repos: { getBranchRules: "rules" } },
    paginate: async method => {
      assert.equal(method, "files");
      return [{ filename: "README.md" }];
    },
  };
  const collect = () => getEvidence({ github, context, core: { info() {} } }, { RUNNER_TEMP: dir });
  await collect();
  assert.equal(fs.existsSync(file), false);

  let filename = ".github/workflows/ci-auto-merge.yml";
  github.paginate = async (method, params) => {
    if (method === "files") return [{ filename }];
    assert.equal(params.branch, "main");
    return [{ type: "required_status_checks" }];
  };
  github.graphql = async () => ({ __type: { inputFields: [] } });
  await assert.rejects(collect(), /protected auto-merge requirements/);
  assert.equal(fs.existsSync(file), false);
  filename = ".github/actions/manage-dependabot-auto-merge/parse-dependabot-metadata.js";
  github.graphql = async () => ({ __type: { inputFields: [{ name: "expectedHeadOid" }] } });
  await collect();
  const evidence = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(evidence.auto_merge_input_fields, ["expectedHeadOid"]);
  assert.deepEqual(evidence.rule_types, ["required_status_checks"]);
});
