"use strict";

const { webSearchTool } = require("@openai/agents");
const { allowedDomains } = require("../config/research.json");

const webSearch = webSearchTool({ filters: { allowedDomains } });

module.exports = { webSearch };
