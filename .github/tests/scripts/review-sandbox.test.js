"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { dockerArgs, run } = require("../../scripts/review-sandbox");

const request = { head: "a".repeat(40), root: "/work", profile: "playwright",
  image: "ghcr.io/vanillaicecube/review@sha256:" + "c".repeat(64) };

test("manual profile runs offline without caller environment, tokens or writable host mounts", () => {
  const encoded = run({ GITHUB_WORKSPACE: request.root, HEAD: request.head, PROFILE: request.profile,
    IMAGE: request.image, SECRET: "secret", PATH: "/bin" }, (cmd, args, options) => {
    assert.equal(cmd, "docker");
    assert.deepEqual(options.env, { PATH: "/bin" });
    for (const flag of ["--network=none", "--cap-drop=ALL", "--read-only"]) assert.ok(args.includes(flag));
    assert.deepEqual(args.filter(a => a.startsWith("--mount")), ["--mount=type=bind,src=/work/subject,dst=/subject,readonly"]);
    return { status: 1, stdout: "keyboard trap", stderr: "" };
  });
  const evidence = JSON.parse(Buffer.from(encoded, "base64"));
  assert.equal(evidence.passed, false);
  assert.equal(evidence.head, request.head);
});

test("unsigned images, arbitrary commands and host path injection are rejected", () => {
  for (const override of [{ profile: "bash" }, { root: "/tmp,src=/" }, { image: "latest" }, { head: "main" }]) {
    assert.throws(() => dockerArgs({ ...request, ...override }));
  }
});
