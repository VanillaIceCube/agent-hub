"use strict";

const { stripVTControlCharacters } = require("node:util");
const { request } = require("./github");
const { owner, repositories } = require("./judeverse");

const discussion = /(?:prior[-_ ]?reviews?|pull_request_review|review[-_ ]?(?:comments|threads|input)|conversation[-_ ]?history|issue_comment|discussion_r\d+|\/pull\/\d+#|\/pulls\/\d+\/(?:reviews|comments))/i;

function filtered(text) {
  if (discussion.test(text) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(text)) return "[withheld]";
  return stripVTControlCharacters(text)
    .replace(/(?:github_pat_|gh[opusr]_|sk-|xox[baprs]-)[\w-]{8,}/gi, "[redacted]")
    .replace(/https?:\/\/[^\s"'<>]+[?@][^\s"'<>]*/gi, "[redacted URL]")
    .replace(/(?:bearer|basic)\s+\S+/gi, "[redacted]")
    .replace(/^.*(?:authorization|cookie|password|passwd|token|api[_-]?key|secret|credentials?)["']?\s*[:=].*$/gim, "[redacted]")
    .replace(/[\w.+-]{1,64}@[\w.-]{1,255}\.\w+/g, "[redacted email]")
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
}

function cleanEvidence(value) {
  if (typeof value === "string") return filtered(value).slice(0, 12000);
  if (Array.isArray(value)) return value.map(cleanEvidence);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanEvidence(item)]));
  }
  return value;
}

// The caller selects a topic. Only trusted workflow code supplies a repository and token.
const sources = {
  codeql: {
    path: "code-scanning/alerts?state=open&tool_name=CodeQL&per_page=100",
    select: alert => ({
      number: alert.number, rule: alert.rule?.id, description: alert.rule?.description,
      severity: alert.rule?.security_severity_level ?? alert.rule?.severity,
      ref: alert.most_recent_instance?.ref, commit: alert.most_recent_instance?.commit_sha,
      path: alert.most_recent_instance?.location?.path, line: alert.most_recent_instance?.location?.start_line,
      message: alert.most_recent_instance?.message?.text,
    }),
  },
  dependabot: {
    path: "dependabot/alerts?state=open&per_page=100",
    select: alert => ({
      number: alert.number, package: alert.dependency?.package?.name, ecosystem: alert.dependency?.package?.ecosystem,
      manifest: alert.dependency?.manifest_path, advisory: alert.security_advisory?.ghsa_id,
      summary: alert.security_advisory?.summary, severity: alert.security_advisory?.severity,
      classification: alert.security_advisory?.classification,
      affected: alert.security_vulnerability?.vulnerable_version_range,
      fix: alert.security_vulnerability?.first_patched_version?.identifier,
    }),
  },
  rules: {
    path: "rules/branches/main",
    select: rule => ({ type: rule.type, parameters: rule.parameters }),
  },
  protection: {
    path: "branches/main/protection",
    select: data => ({ required: data.required_status_checks?.contexts,
      approvals: data.required_pull_request_reviews?.required_approving_review_count }),
  },
  permissions: {
    path: "actions/permissions",
    select: ({ enabled, allowed_actions, sha_pinning_required }) => ({ enabled, allowed_actions, sha_pinning_required }),
  },
  ci: {
    path: "actions/workflows/ci-orchestrator.yml/runs?per_page=10",
    select: data => data.workflow_runs.map(({ id, head_sha, run_attempt, status, conclusion }) =>
      ({ id, head_sha, run_attempt, status, conclusion })),
  },
};

async function repositoryEvidence(repository, token, topic, get = request) {
  if (!Object.hasOwn(sources, topic) || !repositories.some(repo => owner + "/" + repo === repository)) {
    throw new Error("Unknown repository evidence request.");
  }
  if (!token) return { status: "unavailable" };
  const { path, select } = sources[topic];
  try {
    const data = await get("repos/" + repository + "/" + path, token);
    if (!Array.isArray(data)) return cleanEvidence(select(data));
    return { status: data.length >= 100 ? "possibly truncated" : "available",
      items: cleanEvidence(data.slice(0, 100).map(select)) };
  } catch (error) {
    return { status: [401, 403].includes(error.status) ? "denied" : "unavailable" };
  }
}

const reviewIssueFields = `
  number title body repository { nameWithOwner isPrivate }
  issueType { name }
  issueFieldValues(first:10) { nodes { ... on IssueFieldSingleSelectValue { name } } }
  status { name }
`;

function reviewIssue(issue) {
  return {
    repository: issue.repository.nameWithOwner, number: issue.number, title: filtered(issue.title),
    issueType: issue.issueType?.name ?? null, fields: issue.issueFieldValues.nodes, status: issue.status?.name,
    description: filtered((issue.body || "").split("<details>")[0]).slice(0, 12000),
  };
}

async function linkedIssues(github, target, extraFields = "") {
  const { repository } = await github.graphql(`query($owner:String!, $repo:String!, $number:Int!) {
    repository(owner:$owner,name:$repo) { pullRequest(number:$number) {
      closingIssuesReferences(first:10) {
        nodes { ${reviewIssueFields} ${extraFields} }
        pageInfo { hasNextPage }
      }
    } }
  }`, target);
  const page = repository.pullRequest.closingIssuesReferences;
  if (page.pageInfo.hasNextPage) throw new Error("Too many linked issues for a complete review.");
  return page.nodes.filter(issue => issue.repository.isPrivate === false &&
    repositories.some(repo => owner + "/" + repo === issue.repository.nameWithOwner));
}

module.exports = { linkedIssues, reviewIssue, reviewIssueFields, repositoryEvidence, topics: Object.keys(sources), filtered, discussion, cleanEvidence };
