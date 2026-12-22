"use strict";

function prepare({ evidence }) {
  const { upstream_gates, codeql_interpretation } = evidence.security;
  const required = ["secret_scan", "dependency_vulnerability", "dependency_malware"];
  return codeql_interpretation?.approval_eligible === true &&
    required.every(key => upstream_gates?.[key] === "success");
}

module.exports = { name: "RoboCop", prepare };
