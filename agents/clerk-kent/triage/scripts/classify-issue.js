"use strict";

const { sentence } = require("../../../shared/core/scripts/text");
const { sharedOwners } = require("../../../shared/core/scripts/judeverse");
const { TriageError } = require("../../../shared/core/scripts/github");
const { limit, search } = require("./issue-candidates");
const { hash, planMarker, splitBody } = require("./feedback-tickets");

const fields = {
  type: ["Bug", "Feature", "Enhancement", "Refactor", "Chore", "Research"],
  priority: ["P0", "P1", "P2", "P3"],
  domain: ["Frontend", "Backend", "Cloud", "Product"],
  size: ["XS", "S", "M", "L", "XL"],
};
const owners = ["product", ...sharedOwners];

function schema(count) {
  const properties = {};
  for (const [name, values] of Object.entries(fields)) properties[name] = { type: "string", enum: values };
  Object.assign(properties, {
    title: { type: "string" },
    summary: { type: "string" },
    parent: { type: "integer", minimum: 0, maximum: count },
    owner: { type: "string", enum: owners },
    sisters: { type: "array", items: { type: "integer", minimum: 1 } },
    verification: { type: "string" },
  });
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

function validate(plan, count, legacy = false) {
  for (const [name, values] of Object.entries(fields)) {
    if (!values.includes(plan?.[name])) throw new TriageError(`Invalid issue ${name}.`);
  }
  if (!Number.isInteger(plan.parent) || plan.parent < 0 || plan.parent > count) {
    throw new TriageError("Invalid parent selection.");
  }
  const lengths = { title: 100, summary: 450 };
  if (!legacy) {
    if (!owners.includes(plan.owner)) throw new TriageError("Invalid shared owner.");
    if (!Array.isArray(plan.sisters) || plan.sisters.length > count ||
        plan.sisters.some(index => !Number.isInteger(index) || index < 1 || index > count)) {
      throw new TriageError("Invalid sister selection.");
    }
    const required = schema(count).required;
    if (Object.keys(plan).some(key => !required.includes(key)) ||
        ![plan.title, plan.summary, plan.verification].every(sentence)) throw new TriageError("Invalid issue fields.");
    lengths.verification = 450;
  }
  for (const [name, max] of Object.entries(lengths)) {
    const value = plan[name];
    if (typeof value !== "string" || !value.trim() || Array.from(value).length > max) {
      throw new TriageError(`Invalid issue ${name}.`);
    }
  }
}

function question(report, candidates, ownerHint = null) {
  return {
    title: report.issue.title.slice(0, 256),
    report: splitBody(report.issue.body ?? "").visible.slice(0, 6000),
    source: report.source.repo,
    shared_owner_hint: ownerHint,
    candidates: candidates.map((item, i) => ({ index: i + 1, ...item })),
  };
}

async function classify(report, candidates, ownerHint = null) {
  const plan = await report.decide(question(report, candidates, ownerHint));
  validate(plan, candidates.length);
  return plan;
}

async function propose(report) {
  const { reader, source, issue } = report;
  const candidates = report.choices ?? await search(reader, source, issue);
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
    const maxCandidates = limit * (sharedOwners.length + 2);
    validate(saved.plan, maxCandidates, legacy);
    if (typeof saved.originalTitle !== "string" || !/^[a-f0-9]{64}$/.test(saved.bodyHash)) throw new Error();
    if (saved.parent !== null && !valid(saved.parent.repo, saved.parent.number)) throw new Error();
    if (!legacy && (!Array.isArray(saved.sisters) || saved.sisters.length > maxCandidates ||
        saved.sisters.some(pair => !Array.isArray(pair) || pair.length !== 2 || !valid(...pair)))) throw new Error();
    return saved;
  } catch {
    throw new TriageError("Invalid saved issue plan.");
  }
}

module.exports = { fields, schema, validate, question, classify, propose, encode, decode };
