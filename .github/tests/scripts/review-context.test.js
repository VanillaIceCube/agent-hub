"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { reviewerFor } = require("../../scripts/review-context");
const root = path.resolve(__dirname, "../../../agents");

test("only registered reviewers may use the shared review action", () => {
  for (const role of ["obi-wan", "lint-eastwood", "robo-cop"]) {
    assert.equal(typeof reviewerFor(role).prepare, "function");
  }
  for (const role of ["", "__proto__", "constructor", "../robo-cop"]) assert.throws(() => reviewerFor(role));
});

test("agent scripts depend only on their own code and shared agent code", () => {
  for (const file of fs.globSync("**/scripts/**/*.js", { cwd: root })) {
    const owner = file.split(path.sep)[0];
    const script = path.join(root, file);
    require(script);
    for (const dependency of require.cache[script].children) {
      const target = path.relative(root, dependency.filename);
      const [directory] = target.split(path.sep);
      assert.ok(directory === owner || directory === "shared", `${file} imports ${target}`);
    }
  }
});

test("each agent script has a matching test under its responsibility", () => {
  const scripts = fs.globSync("*/*/scripts/*.js", { cwd: root });
  const expected = scripts.map(file => {
    const [agent, task, , name] = file.split(path.sep);
    assert.match(agent, /^[a-z]+(?:-[a-z]+)*$/);
    assert.match(name, /^[a-z0-9]+(?:-[a-z0-9]+)*\.js$/);
    return path.join(agent, "tests", task, name.replace(/\.js$/, ".test.js"));
  });
  const actual = fs.globSync("*/tests/**/*.test.js", { cwd: root });
  assert.deepEqual(actual.sort(), expected.sort());
});
