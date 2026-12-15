"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { issueFieldValues, missingFields } = require("../../triage/scripts/fields");

test("only unset native fields get defaults, including when the option has a numeric ID", async () => {
  const fields = { Priority: { id: 10, options: ["P1", "P3"] }, Size: { id: 11, options: ["M"] } };
  const writes = [];
  const values = issueFieldValues("repos/example/app/issues/7", async (path, data) => {
    assert.equal(path, "repos/example/app/issues/7/issue-field-values");
    if (data) writes.push(data);
    const rows = [{ issue_field_id: "10", value: 123, single_select_option: { name: "P1" } }];
    if (writes.length) rows.push({ issue_field_id: 11, value: "M" });
    return rows;
  });
  const current = await values.read();
  assert.equal(current.get(10), "P1");
  await values.write(missingFields(fields, current, { Priority: "P3", Size: "M" }));
  await values.write([]);
  assert.deepEqual(writes, [{ issue_field_values: [{ field_id: 11, value: "M" }] }]);
  assert.throws(() => missingFields(fields, current, { Size: "XL" }), /Missing option/);
});

test("a successful POST cannot hide an absent or stale planning field", async () => {
  for (const rows of [[], [{ issue_field_id: 10, value: "P2" }]]) {
    const values = issueFieldValues("repos/example/app/issues/7", async (path, body) => body ? [] : rows);
    await assert.rejects(values.write([{ field_id: 10, value: "P0" }]), /confirm planning fields/);
  }
});
