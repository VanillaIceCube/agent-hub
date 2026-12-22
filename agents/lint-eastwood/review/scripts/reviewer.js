"use strict";

function prepare({ gates }) {
  return gates.lint_result === "success" && gates.test_result === "success";
}

module.exports = { name: "Lint Eastwood", prepare };
