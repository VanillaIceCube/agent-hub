"use strict";

const security = require("./get-security-evidence");

async function prepare({ client, gates, evidence, readEvidence, filtered, env }) {
  const { repo } = client.context.repo;
  const inputs = Object.fromEntries(Object.entries(gates).map(([key, value]) => [key.toUpperCase(), value]));
  const complete = await security(client, { ...inputs, GITHUB_WORKSPACE: env.GITHUB_WORKSPACE, RUNNER_TEMP: env.RUNNER_TEMP });
  const { upstream_gates, codeql_interpretation, security_sensitive_files, gate_reports } = readEvidence("security-evidence.json");
  evidence.security = { upstream_gates, codeql_interpretation, security_sensitive_files,
    reports: Object.fromEntries(Object.entries(gate_reports).map(([key, value]) => [key, filtered(value)])) };
  return complete && ["secret_scan", "dependency_vulnerability", ...(repo === "infrastructure" ? [] : ["dependency_malware"])]
    .every(key => upstream_gates[key] === "success");
}

module.exports = { name: "RoboCop", scans: true, gateway: true, prepare };
