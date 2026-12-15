"use strict";

const { compactText, cleanList } = require("../../../shared/review/scripts/verdict");

const name = "Obi-Wan Code-nobi";

function cleanMajorUpgradeBrief(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const dependency = compactText(value.dependency);
  const recommendation = compactText(value.recommendation);
  // Older review drafts supplied the cause and impact in separate fields.
  const upgradeStory = compactText(value.upgrade_story ?? value.upgradeStory) || cleanList([
    value.upgrade_trigger ?? value.upgradeTrigger,
    value.why_major ?? value.whyMajor ?? value.upstream_summary ?? value.upstreamSummary,
    value.benefits,
  ]).join(" ");
  const repositoryImpact = compactText(
    value.repository_impact ?? value.repositoryImpact ?? value.repository_recommendation ?? value.repositoryRecommendation,
  ) || compactText(value.repository_exposure ?? value.repositoryExposure);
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

module.exports = {
  name,
  writeEvidence: require("./context"),
  assess,
  format: {
    icon: "⚔️",
    findings: "🔎 Findings",
    evidence: "📚 Evidence reviewed",
    actions: "✅ Next step",
  },
  incomplete: {
    summary: "**Review incomplete; check failed.** The full diff extends beyond my review horizon, and a partial reading cannot guide a safe verdict. The path remains closed until every changed line is brought into view.",
    action: "Split the change into smaller pull requests or intentionally raise my reviewed diff budget, then call for my review again.",
  },
};
