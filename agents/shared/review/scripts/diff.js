"use strict";

const hunkHeader = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

// GitHub supplies patches without file headers. Keep coordinates relative to each hunk.
function* changeBlocks(patch) {
  let hunk, left, right;
  let removed = [], added = [];
  for (const line of String(patch ?? "").split(/\r?\n/)) {
    if (line.startsWith("\\")) continue; // Git's missing-final-newline marker
    if (hunk && line.startsWith("-")) {
      removed.push({ line: left++, text: line.slice(1) });
    } else if (hunk && line.startsWith("+")) {
      added.push({ line: right++, text: line.slice(1) });
    } else {
      if (removed.length || added.length) {
        yield { hunk, removed, added };
        removed = [];
        added = [];
      }
      if (hunk && line.startsWith(" ")) {
        left++;
        right++;
        continue;
      }
      const header = hunkHeader.exec(line);
      hunk = header && line;
      if (header) {
        left = Number(header[1]);
        right = Number(header[2]);
      }
    }
  }
  if (removed.length || added.length) yield { hunk, removed, added };
}

module.exports = { changeBlocks };
