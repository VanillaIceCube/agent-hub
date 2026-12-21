"use strict";

const getLockfileEvidence = require("./get-lockfile-evidence");
const { compactText } = require("../../../shared/review/scripts/verdict");

const name = "Obi-Wan Code-nobi";

function cleanMajorUpgradeBrief(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const dependency = compactText(value.dependency);
  const recommendation = compactText(value.recommendation);
  const upgradeStory = compactText(value.upgrade_story);
  const repositoryImpact = compactText(value.repository_impact);
  const sources = (Array.isArray(value.sources) ? value.sources : [])
    .filter((source) => typeof source === "string")
    .map((source) => source.trim())
    .filter((source) => {
      // URL parsing alone repairs malformed input such as https:/example.com.
      if (!/^https?:\/\/[^/\\?#]/i.test(source) || /[\s\\\x00-\x1f\x7f]|%(?![0-9a-f]{2})/i.test(source)) {
        return false;
      }
      try {
        const url = new URL(source);
        return Boolean(url.hostname) && !url.username && !url.password;
      } catch {
        return false;
      }
    });

  if (!dependency && !upgradeStory && !repositoryImpact && !recommendation && !sources.length) return null;
  return { dependency, upgradeStory, repositoryImpact, recommendation, sources };
}

function assess(parsed, { requireMajorUpgradeBrief }) {
  const brief = cleanMajorUpgradeBrief(parsed.major_upgrade_brief);
  if (requireMajorUpgradeBrief) {
    const missing = [
      ["dependency", brief?.dependency],
      ["upgrade_story", brief?.upgradeStory],
      ["repository_impact", brief?.repositoryImpact],
      ["recommendation", brief?.recommendation],
      ["sources", brief?.sources.length],
    ]
      .filter(([, value]) => !value)
      .map(([field]) => field);
    if (missing.length > 0) {
      return { unavailable: `${name} returned an incomplete major-upgrade brief; missing ${missing.join(", ")}.` };
    }
  }
  if (!brief) return {};
  const details = ["## Major upgrade brief", ""];
  for (const [label, value] of [
    ["Dependency", brief.dependency],
    ["Why this upgrade matters", brief.upgradeStory],
    ["Repository impact", brief.repositoryImpact],
    ["Recommendation", brief.recommendation],
    ["Sources", brief.sources.join(", ")],
  ]) {
    if (value) details.push(`- **${label}:** ${value}`);
  }
  return { details };
}

function prerequisites(repo) {
  return ["agent-hub", "infrastructure"].includes(repo) ? [] :
    ["dependency_vulnerability_result", "dependency_malware_result"];
}

function collect({ target, inputs, env, subject }) {
  if (env.DEPENDABOT_PR !== "true") return {};
  const dependencies = JSON.parse(env.UPDATED_DEPENDENCIES_JSON || "[]");
  if (!Array.isArray(dependencies) || !dependencies.length) throw new Error("Missing dependency metadata");
  if (env.EXCLUDED_FILES !== "frontend/package-lock.json" || env.SOURCE_DIFF_BYTES !== "0") return { dependencies };
  const lockfile = getLockfileEvidence({ ...env, BASE_SHA: target.base, HEAD_SHA: target.head,
    DEPENDENCY_VULNERABILITY_RESULT: inputs.dependency_vulnerability_result,
    DEPENDENCY_MALWARE_RESULT: inputs.dependency_malware_result }, subject);
  return { dependencies, lockfile };
}

function required(resources, env) {
  if (env.MAJOR === "true" && !resources["upstream-major-upgrade-evidence"]) throw new Error("Missing release evidence");
  return ["lockfile", "dependencies", ...files].filter(key => key in resources);
}

const files = ["upstream-major-upgrade-evidence", "auto-merge-api-evidence"];

module.exports = {
  prerequisites, files, collect, required,
  name,
  assess,
  format: {
    icon: "⚔️",
    findings: "🔎 Findings",
    evidence: "📚 Evidence reviewed",
    actions: "✅ Next step",
  },
};
