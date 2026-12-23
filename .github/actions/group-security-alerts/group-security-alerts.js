"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { buildAlertRequest, alertDraft } = require("../../../agents/robo-cop/triage/scripts/alert-groups");
const { runTriage, triageFailureMessage } = require("../../../agents/shared/triage/scripts/triage-runner");

async function readAlerts(env) {
  const name = "security-alerts.json";
  if (env.ALERTS_PATH !== path.join(env.RUNNER_TEMP, name)) throw new Error("Unexpected security alert path");
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const file = await fs.promises.open(env.ALERTS_PATH, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("Expected a regular, single-link security alert file");
    return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

async function run(env, send = runTriage) {
  const missing = ["OPENAI_API_KEY", "OPENAI_PROJECT_ID"].filter(key => !env[key]);
  if (missing.length) throw new Error(`Missing secret(s): ${missing.join(" ")}.`);
  const body = buildAlertRequest(env, await readAlerts(env));
  let response;
  try {
    response = await send(body, {
      role: "robo-cop", apiKey: env.OPENAI_API_KEY, projectId: env.OPENAI_PROJECT_ID,
    }, env);
  } catch (error) {
    throw new Error(triageFailureMessage(error));
  }
  const content = alertDraft(response);
  const delimiter = `OPENAI_CONTENT_${randomUUID()}`;
  fs.appendFileSync(env.GITHUB_OUTPUT, `content<<${delimiter}\n${content}\n${delimiter}\n`);
}

if (require.main === module) run(process.env).catch(error => {
  console.error("RoboCop alert grouping failed: " + error.message);
  process.exitCode = 1;
});

module.exports = { run };
