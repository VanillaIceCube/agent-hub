"use strict";

const owner = "VanillaIceCube";
const sharedOwners = ["fullstack-template", "infrastructure", "agent-hub"];
const repositoryIds = {
  "agent-hub": 1474964210, infrastructure: 1414122449, "fullstack-template": 1313249501,
  notoli: 969730279, macromapper: 1313135892, "mera-mera-no-mi-chest": 1490598486,
};
const repositories = Object.keys(repositoryIds).sort();
const roboCop = { id: 302414617, login: "robocop-security-officer[bot]" };

function protectedLabel(label) {
  return ["codex", "jules"].includes(label.name.toLowerCase());
}

function commentMarkerPrefix(repository) {
  const name = repository.toLowerCase();
  return name === "fullstack-template" ? "fullstacktemplate" : name;
}

module.exports = { owner, repositoryIds, repositories, sharedOwners, roboCop, protectedLabel, commentMarkerPrefix };
