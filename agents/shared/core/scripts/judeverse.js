"use strict";

const owner = "VanillaIceCube";
const sharedOwners = ["fullstack-template", "infrastructure", "agent-hub"];
const repositoryIds = Object.freeze({
  "agent-hub": 1474964210, infrastructure: 1414122449, "fullstack-template": 1313249501,
  notoli: 969730279, macromapper: 1313135892, "mera-mera-no-mi-chest": 1490598486,
});

function knownRepository(repository, id) {
  return repositories.some(repo => repository === owner + "/" + repo && repositoryIds[repo] === id);
}

function validateTarget({ repository, base, head, id, pr, run, attempt }) {
  if (!knownRepository(repository, id) ||
      ![base, head].every(sha => typeof sha === "string" && /^[0-9a-f]{40}$/.test(sha)) ||
      ![id, pr, run, attempt].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Error("Invalid review target");
  }
}

const repositories = Object.keys(repositoryIds).sort();
const roboCop = { id: 302414617, login: "robocop-security-officer[bot]" };

function protectedLabel(label) {
  return ["codex", "jules"].includes(label.name.toLowerCase());
}

function commentMarkerPrefix(repository) {
  const name = repository.toLowerCase();
  return name === "fullstack-template" ? "fullstacktemplate" : name;
}

module.exports = { knownRepository, validateTarget, repositoryIds, owner, repositories, sharedOwners, roboCop, protectedLabel, commentMarkerPrefix };
