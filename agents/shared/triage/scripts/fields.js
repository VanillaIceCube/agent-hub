"use strict";

const { TriageError } = require("../../core/scripts/github");

async function loadIssueFields(github, { owner, repo }, { type, required } = {}) {
  const { repository } = await github.graphql(
    `query IssueFields($owner: String!, $repo: String!, $checkType: Boolean!) {
      repository(owner: $owner, name: $repo) {
        issueTypes(first: 25) @include(if: $checkType) { nodes { name } }
        issueFields(first: 40) { nodes {
          ... on IssueFieldCommon { name dataType fullDatabaseId }
          ... on IssueFieldSingleSelect { options { name } }
        } }
      }
    }`,
    { owner, repo, checkType: Boolean(type) },
  );
  if (type && !repository?.issueTypes?.nodes?.some(item => item.name === type)) {
    throw new TriageError(`Native ${type} issue type unavailable.`);
  }
  const fields = {};
  for (const name of ["Priority", "Domain", "Size"]) {
    const field = repository?.issueFields?.nodes?.find(item => item.name?.toLowerCase() === name.toLowerCase());
    const id = Number(field?.fullDatabaseId);
    if (!Number.isSafeInteger(id) || id < 1 || field.dataType !== "SINGLE_SELECT" || !Array.isArray(field.options)) {
      throw new TriageError(`Missing native issue field ${name}.`);
    }
    const options = field.options.map(option => option.name);
    if (required?.[name]?.some(value => !options.includes(value))) {
      throw new TriageError(`Missing required options for ${name}.`);
    }
    fields[name] = { id, options };
  }
  return fields;
}

function issueFieldValues(path, rest) {
  const route = `${path}/issue-field-values`;

  async function read() {
    const rows = await rest(route);
    return new Map(rows.map(row => [Number(row.issue_field_id), row.single_select_option?.name ?? row.value]));
  }

  async function write(changes) {
    if (!changes.length) return;
    await rest(route, { issue_field_values: changes });
    const confirmed = await read();
    if (!changes.every(field => confirmed.get(field.field_id) === field.value)) {
      throw new TriageError("Could not confirm planning fields.");
    }
  }

  return { read, write };
}

function missingFields(fields, current, defaults) {
  const missing = [];
  for (const [name, value] of Object.entries(defaults)) {
    const { id, options } = fields[name];
    if (current.has(id)) continue;
    if (!options.includes(value)) throw new TriageError(`Missing option for ${name}.`);
    missing.push({ field_id: id, value });
  }
  return missing;
}

module.exports = { loadIssueFields, issueFieldValues, missingFields };
