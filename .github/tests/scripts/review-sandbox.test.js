"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { args, build, previewMedia } = require("../../scripts/review-sandbox");

test("media conversion is offline, receives only stdin and removes temporary inputs", t => {
  const directory = temporaryDirectory(t);
  fs.writeFileSync(path.join(directory, "media-10-1-webm.bin"), "movie");
  fs.writeFileSync(path.join(directory, "media-10-2-png.bin"), "picture");
  fs.writeFileSync(path.join(directory, "other.bin"), "unrelated");
  const calls = [];
  previewMedia(directory, (program, args, options) => {
    calls.push({ program, args, input: options.input.toString() });
    return options.input.toString() === "movie" ? Buffer.from("89504e470d0a1a0a", "hex") : Buffer.alloc(0);
  });
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.program, "docker");
    assert.ok(call.args.includes("--network=none"));
    assert.ok(call.args.includes("pipe:0"));
    assert.doesNotMatch(call.args.join(" "), /mount|volume|docker\.sock/);
  }
  assert.deepEqual(fs.readdirSync(directory).sort(), ["media-10-1-webm.png", "other.bin"]);
});

test("networked image setup sees only base manifests and trusted sandbox sources", t => {
  const context = path.join(temporaryDirectory(t), "build");
  let built = false;
  build(context, (program, argv) => {
    if (program === "docker") {
      assert.deepEqual(argv, ["build", "-t", "judeverse-review:local", context]);
      built = true;
      return;
    }
    assert.equal(program, "git");
    if (argv.includes("ls-tree")) {
      assert.ok(argv.includes("pr-base"));
      return Buffer.from("frontend/package.json\nfrontend/docker/Dockerfile\nbackend/.env\n");
    }
    assert.equal(argv.at(-1), "pr-base:frontend/package.json");
    return Buffer.from("{}");
  });
  assert.equal(built, true);
  assert.deepEqual(fs.readdirSync(path.join(context, "dependencies")), ["frontend"]);
  assert.deepEqual(fs.readdirSync(path.join(context, "dependencies/frontend")), ["package.json"]);
});

test("both sandboxes take a single bare repository mount and no host credentials or socket", () => {
  for (const tool of ["checks", "playwright"]) {
    const argv = args(tool, "/work");
    assert.equal(argv.at(-1), tool);
    assert.deepEqual(argv.filter(arg => arg.includes("src=")), ["--mount=type=bind,src=/work/subject,dst=/subject,readonly"]);
    for (const flag of ["--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
      "--user=65534:65534", "--pids-limit=256", "--memory=2500m", "--cpus=2", "--rm"]) {
      assert.ok(argv.includes(flag));
    }
    assert.doesNotMatch(argv.join(" "), /docker\.sock|--privileged|--env|--publish|--volume|--device/);
  }
  assert.throws(() => args("custom", "/work"), /Unknown/);
});
