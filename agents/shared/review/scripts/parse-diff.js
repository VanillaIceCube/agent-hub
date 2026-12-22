"use strict";

// GitHub review comments target the right side of a pull request patch.
function addedLines(patch) {
  const added = new Set();
  let right;
  for (const line of (patch ?? "").split(/\r?\n/)) {
    if (line.startsWith("-") || line.startsWith("\\")) continue;
    if (right !== undefined && (line.startsWith("+") || line.startsWith(" "))) {
      if (line.startsWith("+")) added.add(right);
      right++;
      continue;
    }
    const header = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    right = header ? Number(header[1]) : undefined;
  }
  return added;
}

module.exports = { addedLines };
