"use strict";

const { execFileSync } = require("node:child_process");
const { isDeepStrictEqual } = require("node:util");

module.exports = function getLockfileEvidence(env, cwd = process.cwd()) {
  const vulnerability = env.DEPENDENCY_VULNERABILITY_RESULT;
  const malware = env.DEPENDENCY_MALWARE_RESULT;
  if (vulnerability !== "success" || malware !== "success") {
    throw new Error(`Lockfile review requires successful dependency checks. Vulnerability: ${vulnerability || "missing"}, malware: ${malware || "missing"}.`);
  }

  const updates = JSON.parse(env.UPDATED_DEPENDENCIES_JSON || "[]");
  if (!Array.isArray(updates) || !updates.length || updates.some(update =>
    update.packageEcosystem !== "npm_and_yarn" || !update.dependencyName ||
    !update.prevVersion || !update.newVersion || update.prevVersion === update.newVersion
  )) throw new Error("Missing Dependabot npm package names or version transitions.");

  const read = sha => JSON.parse(execFileSync("git", ["show", sha + ":" + env.EXCLUDED_FILES], { cwd, maxBuffer: 5_000_000 }));
  const before = read(env.BASE_SHA);
  const after = read(env.HEAD_SHA);
  const changes = [];
  const unmatched = new Set(updates);
  for (const [location, next] of Object.entries(after.packages)) {
    const prior = before.packages[location];
    if (isDeepStrictEqual(prior, next)) continue;
    const update = updates.find(item =>
      ("/" + location).endsWith("/node_modules/" + item.dependencyName) &&
      prior?.version === item.prevVersion && next.version === item.newVersion
    );
    if (!update) throw new Error("Unexpected package change in the lockfile.");

    // Apply only the declared bump to the old tree. Any other edit must remain visible.
    const { version, resolved, integrity } = next;
    if (!resolved || !integrity || prior.resolved === resolved || prior.integrity === integrity) {
      throw new Error("The updated package is missing its new tarball or integrity value.");
    }
    if (before.lockfileVersion === 2) {
      // npm v2 also stores the same package under dependencies.
      const names = location.slice("node_modules/".length).split("/node_modules/");
      const mirror = names.reduce((parent, key) => parent?.dependencies?.[key], before);
      if (mirror?.version !== prior.version) throw new Error("Inconsistent npm v2 package version.");
      Object.assign(mirror, { version, resolved, integrity });
    }
    Object.assign(prior, { version, resolved, integrity });
    changes.push({ location, from: update.prevVersion, to: version });
    unmatched.delete(update);
  }
  if (unmatched.size || !isDeepStrictEqual(before, after)) {
    throw new Error("Lockfile does not match the complete set of declared dependency changes.");
  }
  return { head: env.HEAD_SHA, file: env.EXCLUDED_FILES, changes, vulnerability, malware };
};
