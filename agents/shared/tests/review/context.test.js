"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../fixtures/temporary-directory");
const { writeReviewContext } = require("../../review/scripts/context");

test("binary-safe evidence precedes attributed history and the numbered diff", async t => {
  const root = temporaryDirectory(t);
  const input = path.join(root, "context");
  const history = path.join(root, "prior");
  const diff = path.join(root, "diff");
  fs.writeFileSync(history, "previous");
  fs.writeFileSync(diff, "+7 changed");
  const evidence = Buffer.from([0x61, 0xe2, 0x82]);
  await writeReviewContext({ name: "Code", writeEvidence: write => write(evidence) }, {
    CONTEXT_PATH: input, PRIOR_REVIEWS_PATH: history, DIFF_PATH: diff,
  });
  const suffix = "\n=== PRIOR CODE REVIEWS ===\nprevious\n=== LINE-NUMBERED PULL REQUEST DIFF ===\n+7 changed";
  assert.deepEqual(fs.readFileSync(input), Buffer.concat([evidence, Buffer.from(suffix)]));
});
