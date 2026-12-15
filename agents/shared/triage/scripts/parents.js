"use strict";

const { TriageError } = require("../../core/scripts/github");

async function childById(github, id) {
  const { node } = await github.graphql(
    `query($id: ID!) { node(id: $id) { ... on Issue { id parent { id } } } }`, { id },
  );
  if (node?.id !== id) throw new TriageError(`Cannot confirm child issue ${id}.`);
  return node;
}

async function attachIfMissing(github, parentId, childId, readChild = () => childById(github, childId)) {
  if (parentId === childId) return false;
  const child = await readChild();
  if (child?.id !== childId) return false;
  if (child.parent) return child.parent.id === parentId;

  await github.graphql(
    `mutation($parent: ID!, $child: ID!) {
      addSubIssue(input: {issueId: $parent, subIssueId: $child}) { subIssue { id } }
    }`,
    { parent: parentId, child: childId },
  );
  const confirmed = await readChild();
  if (confirmed?.id !== childId || confirmed.parent?.id !== parentId) {
    throw new TriageError("Could not confirm the parent link.");
  }
  return true;
}

module.exports = { attachIfMissing };
