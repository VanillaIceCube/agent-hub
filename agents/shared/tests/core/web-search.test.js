"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { webSearch } = require("../../core/tools/web-search");

test("hosted search stays restricted to public research domains", () => {
  const domains = webSearch.providerData.filters.allowed_domains;
  assert.ok(domains.includes("docs.github.com"));
  assert.ok(domains.includes("developers.openai.com"));
  assert.ok(!domains.includes("github.com"));
  assert.ok(domains.every(domain => /^[a-z0-9.-]+$/.test(domain)));
});
