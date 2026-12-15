"use strict";

const { issueKey, issueRef } = require("../../../shared/triage/scripts/issues");
const { allowed, eligible, issueDetails, openIssue } = require("./issue-access");

const limit = 12;
const stopWords = new Set([
  "about", "after", "again", "been", "being", "button", "could", "does", "doing",
  "feedback", "from", "have", "into", "just", "like", "need", "only", "please",
  "report", "should", "some", "something", "that", "their", "them", "then", "there",
  "these", "they", "this", "user", "want", "when", "where", "which", "with",
  "would",
]);

function terms(title) {
  const words = title.toLowerCase().match(/[a-z0-9]{3,32}/g) ?? [];
  return [...new Set(words)].filter(word => !stopWords.has(word));
}

function references(line) {
  const pattern = /(?<![\w/])(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|([\w.-]+\/[\w.-]+)#)([1-9]\d*)\b/gi;
  return Array.from(line.matchAll(pattern), ([, url, short, number]) => ({
    repo: (url || short).toLowerCase(), number: Number(number),
  }));
}

function explicitLinks(issue) {
  const [owner] = issueRef(issue).repo.split("/");
  if (issue.author?.login.toLowerCase() !== owner) return [];
  const result = [];
  let fence;
  for (const line of (issue.body ?? "").split("\n")) {
    const text = line.trimStart();
    if (fence) {
      if (text.startsWith(fence)) fence = null;
      continue;
    }
    if (text.startsWith("```") || text.startsWith("~~~")) {
      fence = text.slice(0, 3);
      continue;
    }
    if (text.startsWith(">") || line.startsWith("    ") || line.startsWith("\t")) continue;
    const statement = line.replace(/^[ *-]+/, "");
    let kind;
    if (/^(?:this (?:issue|work) (?:is )?)?(?:blocked by|depends on)\b/i.test(statement)) kind = "blocked";
    else if (/^(?:this (?:issue|work) )?(?:blocks|blocking)\b/i.test(statement)) kind = "blocking";
    else if (/^(?:companion|counterpart|sister|related to)\b/i.test(statement)) kind = "peer";
    else continue;
    for (const target of references(statement)) result.push({ kind, target });
  }
  return result;
}

function candidate(repo, issue) {
  return { repo, number: issue.number, title: issue.title.slice(0, 160), excerpt: (issue.body ?? "").slice(0, 300) };
}

function description(item) {
  if (item?.repository.visibility !== "PUBLIC" || !allowed.includes(issueRef(item).repo)) return null;
  return `${issueKey(issueRef(item))} ${item.title.slice(0, 160)}`;
}

async function search(reader, source, issue) {
  const words = terms(issue.title).slice(0, 4);
  const scopes = allowed.map(repo => `repo:${repo}`).join(" ");
  const found = new Map();
  for (let i = 0; i < words.length && found.size < limit; i += 2) {
    const q = `${scopes} is:public is:issue is:open in:title,body ${words.slice(i, i + 2).join(" ")}`;
    const { items } = await reader.rest(`search/issues?${new URLSearchParams({ q, per_page: 8 })}`);
    for (const item of items) {
      const repo = item.repository_url.replace(/^https:\/\/api\.github\.com\/repos\//, "").toLowerCase();
      const id = issueKey({ repo, number: item.number });
      if (allowed.includes(repo) && id !== issueKey(source) && openIssue(item)) found.set(id, item.node_id);
      if (found.size === limit) break;
    }
  }
  if (!found.size) return [];
  const { nodes } = await reader.graphql(
    `query FeedbackSearchEvidence($ids:[ID!]!) {
      nodes(ids:$ids) { ... on Issue {
        ${issueDetails}
        parent { number title repository { nameWithOwner visibility } }
        subIssues(first:10) { nodes { number title repository { nameWithOwner visibility } } }
      } }
    }`, { ids: [...found.values()] },
  );
  return nodes.filter(item => eligible(item) && found.has(issueKey(issueRef(item)))).map(item => ({
    ...candidate(issueRef(item).repo, item),
    parent: description(item.parent),
    children: item.subIssues.nodes.map(description).filter(Boolean),
    relationships: explicitLinks(item).filter(({ target }) => allowed.includes(target.repo))
      .slice(0, 10).map(({ kind, target }) => `${kind}: ${issueKey(target)}`),
  }));
}

module.exports = { limit, terms, references, explicitLinks, candidate, search };
