"use strict";

const { commentMarkerPrefix } = require("../../core/scripts/judeverse");
const { changeBlocks } = require("./diff");

const reviewDeliveryPattern = /(?:\r?\n\r?\n)?<!-- agent-hub-run:(\d+):([a-f0-9]+)(?::([1-9]\d*))? -->$/;

function stripCodeFences(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```[a-zA-Z]*\n?/, "")
    .replace(/```$/, "")
    .trim();
}

function normalize(text) {
  return compactText(text).toLowerCase();
}

function hunkHeader(text) {
  return (
    String(text || "")
      .split(/\r?\n/)
      .find((line) => line.startsWith("@@")) || ""
  );
}

function inlineCommentKey(path, line, body, hunk) {
  return [path, String(line), normalize(body), normalize(hunk)].join("\u0000");
}

const reviewStates = new Map([
  ["APPROVE", "APPROVED"],
  ["REQUEST_CHANGES", "CHANGES_REQUESTED"],
  ["COMMENT", "COMMENTED"],
]);

function reviewStateForEvent(event) {
  return reviewStates.get(event) ?? event;
}

function compactText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanList(values) {
  return (Array.isArray(values) ? values : [])
    .map(compactText)
    .filter(Boolean);
}

function cleanFindings(values) {
  return (Array.isArray(values) ? values : [])
    .map((finding) => {
      if (typeof finding === "string") {
        return { body: compactText(finding), path: "", line: null };
      }
      const path = compactText(finding?.path).replace(/^b\//, "");
      const line = Number(finding?.line);
      return {
        body: compactText(finding?.body),
        path,
        line: Number.isInteger(line) && line > 0 ? line : null,
      };
    })
    .filter((finding) => finding.body);
}

function renderFinding(finding) {
  if (!finding.path) return `- ${finding.body}`;
  const target =
    finding.line == null ? finding.path : `${finding.path}:${finding.line}`;
  return `- \`${target.replace(/`/g, "")}\` — ${finding.body}`;
}

function renderReviewBody({
  reviewer,
  summary,
  findings = [],
  evidence = [],
  actions = [],
  details = [],
}) {
  const { format, name } = reviewer;
  const sections = [
    `## ${format.icon} ${name}`,
    "",
    compactText(summary),
  ];
  if (details.length) sections.push("", ...details);

  for (const [header, lines] of [
    [format.findings, cleanFindings(findings).map(renderFinding)],
    [format.evidence, cleanList(evidence).map(item => `- ${item}`)],
    [format.actions, cleanList(actions).map(item => `- ${item}`)],
  ]) {
    if (lines.length) sections.push("", `## ${header}`, "", ...lines);
  }

  return sections.join("\n");
}

function addedLinesByFile(files) {
  const valid = new Map();
  for (const { filename, patch } of files) {
    const lines = new Map();
    for (const { added, hunk } of changeBlocks(patch)) {
      for (const { line } of added) lines.set(line, hunk);
    }
    if (lines.size) valid.set(filename, lines);
  }
  return valid;
}

function parseReview(raw, reviewer, evidence) {
  const personaName = reviewer.name;
  const reviewJson = String(raw || "").trim();
  if (
    !reviewJson ||
    reviewJson.startsWith("Missing secret") ||
    reviewJson.startsWith("OpenAI ")
  ) {
    return { unavailable: reviewJson || `${personaName} did not return a review.` };
  }

  let parsed;
  try {
    parsed = JSON.parse(stripCodeFences(reviewJson));
  } catch {
    return { unavailable: `${personaName} returned invalid JSON.` };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { unavailable: `${personaName} returned a review with an invalid structure.` };
  }

  const { event } = parsed;
  if (!reviewStates.has(event)) {
    return { unavailable: `${personaName} returned a review with an invalid event.` };
  }
  const summary = compactText(parsed.summary);
  if (!summary) {
    return { unavailable: `${personaName} returned a review without a summary.` };
  }
  const assessment = reviewer.assess?.(parsed, evidence);
  return { parsed, reviewer, summary, findings: cleanFindings(parsed.findings), ...assessment };
}

function unavailableReviewMarker(personaName, headSha, repository) {
  const persona = personaName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `<!-- ${commentMarkerPrefix(repository)}-ai-review-unavailable:${persona}:${headSha} -->`;
}

function unavailableReviewBody(reviewer, marker) {
  return [
    marker,
    `## ${reviewer.format.icon} ${reviewer.name}`,
    "",
    "**Review unavailable.** OpenAI could not produce a usable review for this commit.",
    "",
    "This is not an approval or a finding. See the independent CI gates for their results. Restore OpenAI access, then rerun this review for the current commit.",
  ].join("\n");
}

function incompleteReview(reviewer, diffBytes, maxBytes) {
  const size = Number(diffBytes);
  const limit = Number(maxBytes);
  if (!Number.isSafeInteger(size) || !Number.isSafeInteger(limit) || limit <= 0 || size <= limit) {
    throw new Error("Expected a diff larger than the review budget.");
  }
  return {
    reviewer,
    summary: reviewer.incomplete.summary,
    findings: [],
    parsed: {
      event: "COMMENT",
      evidence: [`The reviewable source diff is ${size} bytes; my review budget is ${limit} bytes.`],
      actions: [reviewer.incomplete.action],
    },
  };
}

function placeComments(proposed, files, priorComments) {
  const valid = addedLinesByFile(files);
  const priorCommentKeys = new Set();
  for (const comment of priorComments) {
    priorCommentKeys.add(inlineCommentKey(
      comment.path,
      comment.line || comment.original_line || "",
      comment.body,
      hunkHeader(comment.diff_hunk),
    ));
  }

  let malformed = 0;
  let suppressed = 0;
  const comments = [];
  const unplacedComments = [];
  for (const comment of Array.isArray(proposed) ? proposed : []) {
    const path = String(comment?.path || "")
      .replace(/^b\//, "")
      .trim();
    const line = Number(comment?.line);
    const validLine = Number.isInteger(line) && line > 0;
    const text = typeof comment?.body === "string" ? comment.body.trim() : "";
    const currentHunk = validLine ? valid.get(path)?.get(line) : undefined;
    if (!path || !text || !currentHunk) {
      if (text) {
        unplacedComments.push({
          path: path || "unknown file",
          line: validLine ? line : null,
          body: text,
        });
      } else {
        malformed += 1;
      }
      continue;
    }

    const duplicateKey = inlineCommentKey(path, line, text, currentHunk);
    if (priorCommentKeys.has(duplicateKey)) {
      suppressed += 1;
      continue;
    }
    comments.push({ path, line, side: "RIGHT", body: text });
  }
  return { comments, unplacedComments, suppressed, malformed };
}

function prepareReview(review, { files, ownPriorReviews, priorComments }) {
  const { parsed, reviewer, summary, findings, details } = review;
  const { event, evidence, actions } = parsed;
  const { comments, unplacedComments, suppressed, malformed } = placeComments(parsed.comments, files, priorComments);
  const body = renderReviewBody({
    reviewer, summary, findings: [...findings, ...unplacedComments], evidence, actions, details,
  });

  const latestOwnReview = ownPriorReviews
    .filter((review) => review.submitted_at)
    .sort(
      (left, right) =>
        new Date(right.submitted_at) - new Date(left.submitted_at),
    )[0];
  const repeatedBody =
    latestOwnReview &&
    normalize(latestOwnReview.body?.replace(reviewDeliveryPattern, "")) === normalize(body);
  const decisionUnchanged =
    latestOwnReview && latestOwnReview.state === reviewStateForEvent(event);
  const unchanged =
    (parsed.unchanged === true || suppressed > 0 || repeatedBody) &&
    comments.length === 0 && findings.length === 0 && unplacedComments.length === 0 &&
    decisionUnchanged && !details;
  if (unchanged) return { body: renderReviewBody({ reviewer, summary }), comments };
  return { body, comments, suppressed, unplaced: unplacedComments.length, malformed };
}

module.exports = {
  parseReview, prepareReview, incompleteReview, renderReviewBody, compactText, cleanList,
  unavailableReviewMarker, unavailableReviewBody, reviewDeliveryPattern, reviewStateForEvent,
};
