"use strict";

const compactText = text => String(text || "").replace(/\s+/g, " ").trim();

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

async function prepare({ client, env, evidence, readEvidence }) {
  if (env.UPGRADE) {
    const { writeUpstreamMajorUpgradeEvidence } = require("./get-major-upgrade-evidence");
    await writeUpstreamMajorUpgradeEvidence(client, { RUNNER_TEMP: env.RUNNER_TEMP, UPDATED_DEPENDENCIES_JSON: env.UPGRADE });
    evidence.majorUpgrade = readEvidence("upstream-major-upgrade-evidence.json");
  }
  if (client.context.repo.repo !== "infrastructure") {
    evidence.autoMerge = await require("./get-auto-merge-evidence")(client, env);
  }
  return true;
}

module.exports = { name, gateway: true, prepare, assess };
