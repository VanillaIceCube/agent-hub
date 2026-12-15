"use strict";

const fs = require("node:fs");
const { prepareDiff } = require("../../../agents/shared/review/scripts/diff");

async function main(env) {
  const refs = [env.BASE_SHA, env.HEAD_SHA];
  const maxBytes = Number(env.MAX_BYTES);
  if (!refs.every(ref => /^[a-f0-9]{40}$/.test(ref))) throw new Error("Expected full base and head commit SHAs.");
  if (!/^[1-9]\d*$/.test(env.MAX_BYTES) || !Number.isSafeInteger(maxBytes)) throw new Error("Invalid diff byte budget.");
  if (!["true", "false"].includes(env.OMIT_FRONTEND_NPM_LOCKFILE)) throw new Error("Invalid lockfile exclusion setting.");

  console.log(`Base: ${refs[0]}\nHead: ${refs[1]}`);
  const { scope, numbered, actualBytes, excluded, truncated } = await prepareDiff({
    refs,
    maxBytes,
    omitLockfile: env.OMIT_FRONTEND_NPM_LOCKFILE === "true",
    tempDir: env.RUNNER_TEMP,
  });
  if (truncated) {
    console.log(`::warning::Diff was too large (${actualBytes} bytes). Truncated to ${maxBytes} bytes.`);
  }
  console.log(`Diff size: ${Math.min(actualBytes, maxBytes)} bytes`);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, scope);
  fs.appendFileSync(env.GITHUB_OUTPUT, [
    `linediff_path=${numbered}`, `diff_bytes=${actualBytes}`, `excluded_files=${excluded}`,
    `max_bytes=${maxBytes}`, `truncated=${truncated}`, "",
  ].join("\n"));
}

main(process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
