"use strict";

const { createHash } = require("node:crypto");
const { issueDefaults } = require("../../../shared/triage/scripts/issues");

const planMarker = "<!-- feedback-triage-v1 ";
const parentMarker = "<!-- feedback-shared-parent-v1:";
const heading = "\n\n## Original feedback\n\n";

function hash(text) {
  return createHash("sha256").update(text).digest("hex");
}

// Match the UUIDv5 references already used to recover shared parents after interrupted runs.
function parentId(nodeId) {
  const urlNamespace = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");
  const bytes = createHash("sha1").update(urlNamespace).update(nodeId).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex", 0, 16);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function quote(text) {
  // Keep mentions, issue numbers, links and emoji literal in GitHub's rendered HTML.
  const html = text.replace(/\r\n?/g, "\n").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replace(/@(?=[\w-])|#(?=\d)|(?<=\bgh)-(?=\d)|:(?=\/\/|[+\w-]+:)|(?<=www)\./gi, "<span>$&</span>");
  const paragraphs = html.split(/\n(?:[ \t]*\n)+/).map(line => line.replaceAll("\n", "<br>"));
  return `<blockquote>\n<p>${paragraphs.join("</p>\n<p>")}</p>\n</blockquote>`;
}

// A marker inside the reporter's text cannot stand in for the final metadata lines.
function splitBody(body) {
  const lines = body.trimEnd().split("\n");
  const last = lines.at(-1);
  if (last.startsWith(parentMarker)) {
    lines.pop();
    return { visible: lines.join("\n").trimEnd(), marker: "", footer: last };
  }
  if (!last.startsWith("<!-- public-feedback:")) return { visible: body.trimEnd(), marker: "", footer: "" };
  lines.pop();
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  const marker = lines.at(-1)?.startsWith(planMarker) && lines.at(-1).endsWith(" -->") ? lines.pop() : "";
  return { visible: lines.join("\n").trimEnd(), marker, footer: last };
}

function withFooter(body, line) {
  const { visible, marker, footer } = splitBody(body);
  if (visible.split("\n").includes(line)) return body;
  const metadata = [marker, footer].filter(Boolean).join("\n");
  return `${visible}  \n${line}\n\n${metadata}`.trimEnd();
}

function feedbackChanges(issue, saved, newMarker) {
  const { plan, originalTitle, bodyHash } = saved;
  const changes = issueDefaults({ type: plan.type }, issue);
  if (issue.title === originalTitle && issue.title !== plan.title) changes.title = plan.title;

  let body = issue.body;
  const start = body.indexOf(heading);
  if (start > 0 && hash(body) === bodyHash) {
    const original = body.slice(start + heading.length)
      .replace(/^(`{3,})\n([\s\S]*?)\n\1\n\n/, (_, fence, text) => `${quote(text)}\n\n`);
    body = `## Summary\n\n${quote(plan.summary.trim())}${heading}${original}`;
  }
  if (newMarker) {
    const { visible, footer } = splitBody(body);
    body = `${visible}\n\n${newMarker}\n${footer}`;
  }
  if (body !== issue.body) changes.body = body;
  return changes;
}

module.exports = { hash, parentId, quote, splitBody, withFooter, feedbackChanges, planMarker, parentMarker };
