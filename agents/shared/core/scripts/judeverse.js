"use strict";

const owner = "VanillaIceCube";
const sharedOwners = ["fullstack-template", "infrastructure", "agent-hub"];
const repositories = [...sharedOwners, "macromapper", "mera-mera-no-mi-chest", "notoli"].sort();
const roboCop = { id: 302414617, login: "robocop-security-officer[bot]" };

function protectedLabel(label) {
  return ["codex", "jules"].includes(label.name.toLowerCase());
}

function commentMarkerPrefix(repository) {
  const name = repository.toLowerCase();
  return name === "fullstack-template" ? "fullstacktemplate" : name;
}

module.exports = { owner, repositories, sharedOwners, roboCop, protectedLabel, commentMarkerPrefix };
