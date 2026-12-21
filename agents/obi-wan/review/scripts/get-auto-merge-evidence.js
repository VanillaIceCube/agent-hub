"use strict";

const { saveEvidence } = require("../../../shared/review/scripts/save-evidence");
const { apiHeaders, apiVersion, listPullFiles } = require("../../../shared/core/scripts/github");

module.exports = async function getAutoMergeEvidence({ github, context, core }, env) {
  const files = await listPullFiles(github, context);
  const affectsAutoMerge = files.some(({ filename }) =>
    filename.startsWith(".github/actions/manage-dependabot-auto-merge/") ||
    filename.startsWith(".github/scripts/dependabot-") ||
    filename === ".github/workflows/ci-auto-merge.yml" ||
    filename === ".github/workflows/ci-orchestrator.yml"
  );
  if (!affectsAutoMerge) return;

  const rules = await github.paginate(github.rest.repos.getBranchRules, {
    ...context.repo, branch: "main", per_page: 100,
    headers: apiHeaders,
  });
  const schema = await github.graphql('query { __type(name: "EnablePullRequestAutoMergeInput") { inputFields { name } } }');
  const evidence = {
    api_version: apiVersion,
    branch_rules_read_with_workflow_token: "success",
    rule_types: rules.map(rule => rule.type),
    auto_merge_input_fields: schema.__type.inputFields.map(field => field.name),
  };
  if (!evidence.rule_types.includes("required_status_checks") || !evidence.auto_merge_input_fields.includes("expectedHeadOid")) {
    throw new Error("Live GitHub API contracts do not satisfy protected auto-merge requirements.");
  }
  saveEvidence(env, "auto-merge-api-evidence.json", evidence);
  core.info(JSON.stringify(evidence));
  return evidence;
};
