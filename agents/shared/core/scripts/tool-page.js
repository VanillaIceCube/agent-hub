"use strict";

const { z } = require("zod");

const offset = z.number().int().min(0).describe("Character offset, initially 0");
const pageSize = 12000;

function page(text, start) {
  if (text.includes("\0")) return { status: "binary" };
  const end = start + pageSize;
  return { text: text.slice(start, end), nextOffset: end < text.length ? end : null };
}

module.exports = { offset, page, pageSize };
