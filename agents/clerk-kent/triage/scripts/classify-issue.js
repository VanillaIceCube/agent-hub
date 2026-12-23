"use strict";

const { readPrompts } = require("../../../shared/core/scripts/prompts");
const { messageTexts, modelSettings } = require("../../../shared/core/scripts/openai");
const { triageFailureMessage } = require("../../../shared/triage/scripts/triage-runner");
const { sharedOwners } = require("../../../shared/core/scripts/judeverse");
const { TriageError } = require("../../../shared/core/scripts/github");
const { limit, search } = require("../../../shared/triage/scripts/issue-candidates");
const { hash, planMarker, splitBody } = require("./feedback-tickets");

// GitHub retries must never restart a failed classification.
class ClassificationError extends Error {}

const fields = {
  type: ["Bug", "Feature", "Enhancement", "Refactor", "Chore", "Research"],
  priority: ["P0", "P1", "P2", "P3"],
  domain: ["Frontend", "Backend", "Cloud", "Product"],
  size: ["XS", "S", "M", "L", "XL"],
};
const owners = ["product", ...sharedOwners];
const lengths = { title: 100, summary: 450, verification: 450 };

function schema(count) {
  const properties = {};
  for (const [name, values] of Object.entries(fields)) properties[name] = { type: "string", enum: values };
  Object.assign(properties, {
    title: { type: "string", maxLength: lengths.title },
    summary: { type: "string", maxLength: lengths.summary },
    parent: { type: "integer", minimum: 0, maximum: count },
    owner: { type: "string", enum: owners },
    sisters: { type: "array", items: { type: "integer", minimum: 1 } },
    verification: { type: "string", maxLength: lengths.verification },
  });
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

function validate(plan, count, legacy = false) {
  for (const [name, values] of Object.entries(fields)) {
    if (!values.includes(plan?.[name])) throw new ClassificationError(`Invalid issue ${name}.`);
  }
  if (!Number.isInteger(plan.parent) || plan.parent < 0 || plan.parent > count) {
    throw new ClassificationError("Invalid parent selection.");
  }
  if (!legacy) {
    if (!owners.includes(plan.owner)) throw new ClassificationError("Invalid shared owner.");
    if (!Array.isArray(plan.sisters) || plan.sisters.length > count ||
        plan.sisters.some(index => !Number.isInteger(index) || index < 1 || index > count)) {
      throw new ClassificationError("Invalid sister selection.");
    }
  }
  for (const [name, max] of Object.entries(lengths)) {
    if (legacy && name === "verification") continue;
    const value = plan[name];
    if (typeof value !== "string" || !value.trim() || Array.from(value).length > max) {
      throw new ClassificationError(`Invalid issue ${name}.`);
    }
  }
}

async function classify(report, candidates, ownerHint = null) {
  if (!report.send) throw new ClassificationError("Configure the source repository's Clerk Kent key and reviewer project.");
  const { system, task } = readPrompts("clerk-kent", "triage");
  const body = {
    ...modelSettings(report.model, report.reasoningEffort),
    max_output_tokens: 4096,
    instructions: system + "\n\n" + task,
    input: JSON.stringify({
      title: report.issue.title.slice(0, 256),
      report: splitBody(report.issue.body ?? "").visible.slice(0, 6000),
      source: report.source.repo,
      shared_owner_hint: ownerHint,
      candidates: candidates.map((item, i) => ({ index: i + 1, ...item })),
    }),
    text: { format: { type: "json_schema", name: "feedback_triage", strict: true, schema: schema(candidates.length) } },
  };
  let result;
  try {
    result = await report.send(body);
  } catch (error) {
    throw new ClassificationError(triageFailureMessage(error));
  }
  if (result?.status !== "completed") throw new ClassificationError("Incomplete issue classification.");
  let plan;
  try {
    const [text] = messageTexts(result.output);
    plan = JSON.parse(text);
  } catch {
    throw new ClassificationError("Could not verify the OpenAI response.");
  }
  validate(plan, candidates.length);
  return plan;
}

async function propose(report) {
  const { reader, source, issue } = report;
  const candidates = await search(reader, source, issue);
  const plan = await classify(report, candidates);
  // Store stable references because a later search may return a different order.
  const selected = candidates[plan.parent - 1];
  const sisters = plan.owner === "product" ? [] : [...new Set(plan.sisters)].map(index => {
    const { repo, number } = candidates[index - 1];
    return [repo, number];
  });
  return {
    plan,
    parent: selected ? { repo: selected.repo, number: selected.number } : null,
    sisters,
    originalTitle: issue.title,
    bodyHash: hash(issue.body ?? ""),
  };
}

function encode(saved) {
  return `${planMarker}${Buffer.from(JSON.stringify(saved)).toString("base64")} -->`;
}

function decode(marker) {
  const valid = (repo, number) => typeof repo === "string" && Number.isSafeInteger(number) && number > 0;
  try {
    const encoded = marker.match(/^<!-- feedback-triage-v1 ([\w+\/-]+={0,2}) -->$/)[1];
    const saved = JSON.parse(Buffer.from(encoded, "base64").toString());
    // Plans from earlier feedback releases selected a parent without choosing an owner.
    const legacy = !Object.hasOwn(saved.plan, "owner");
    validate(saved.plan, limit, legacy);
    if (typeof saved.originalTitle !== "string" || !/^[a-f0-9]{64}$/.test(saved.bodyHash)) throw new Error();
    if (saved.parent !== null && !valid(saved.parent.repo, saved.parent.number)) throw new Error();
    if (!legacy && (!Array.isArray(saved.sisters) || saved.sisters.length > limit ||
        saved.sisters.some(pair => !Array.isArray(pair) || pair.length !== 2 || !valid(...pair)))) throw new Error();
    return saved;
  } catch {
    throw new TriageError("Invalid saved issue plan.");
  }
}

module.exports = { ClassificationError, fields, classify, propose, encode, decode };
