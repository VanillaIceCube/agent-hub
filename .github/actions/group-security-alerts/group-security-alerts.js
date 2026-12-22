"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { requestResponse, respondWithEvidence } = require("../../../agents/shared/core/scripts/openai");
const { readPrompts } = require("../../../agents/shared/core/scripts/prompts");
const { payload, decodeResponse, metrics } = require("../../../agents/shared/triage/scripts/request");

function writeContent(content, env, unavailable) {
  const delimiter = `OPENAI_CONTENT_${randomUUID()}`;
  fs.appendFileSync(env.GITHUB_OUTPUT, `content<<${delimiter}\n${content}\n${delimiter}\n`);
  if (unavailable) {
    console.warn("::warning title=OpenAI response unavailable::No usable OpenAI response was produced. Check quota or tokens, project access, credentials, and service availability.");
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY,
      "### OpenAI response unavailable\n\nNo usable OpenAI response was produced. Check API quota or tokens, project access, credentials, and service availability before rerunning.\n");
  }
}

async function readAlertContext(env) {
  const name = "security-alerts.json";
  if (env.ALERTS_PATH !== path.join(env.RUNNER_TEMP, name)) throw new Error("Unexpected security alert path");
  const { system, task } = readPrompts("robo-cop", "triage", env.GITHUB_REPOSITORY);
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const file = await fs.promises.open(env.ALERTS_PATH, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("Expected a regular, single-link security alert file");
    return { instructions: system + "\n\n" + task, input: await file.readFile("utf8") };
  } finally {
    await file.close();
  }
}

async function run(env, send = requestResponse) {
  const missing = ["OPENAI_API_KEY", "OPENAI_PROJECT_ID"].filter(key => !env[key]);
  if (missing.length) {
    writeContent(`Missing secret(s): ${missing.join(" ")}.`, env, true);
    return;
  }
  const prompt = await readAlertContext(env);
  const body = payload(env, prompt);
  const start = Date.now();
  const responses = [];
  let result;
  try {
    result = decodeResponse(await respondWithEvidence(send, body, {
      apiKey: env.OPENAI_API_KEY, projectId: env.OPENAI_PROJECT_ID,
      onEvidenceRequest: response => responses.push(response),
    }, env));
  } catch {
    result = { content: "OpenAI request failed before a response was received." };
  }
  const { response, content } = result;
  responses.push(response);
  const usage = metrics(responses, Date.now() - start, env);
  console.log(`OpenAI usage evidence: ${JSON.stringify(usage)}`);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY,
    `\n### OpenAI usage evidence\n\n\`\`\`json\n${JSON.stringify(usage, null, 2)}\n\`\`\`\n`);
  writeContent(content, env, content.startsWith("OpenAI "));
}

if (require.main === module) run(process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { run };
