"use strict";

const { z } = require("zod");
const { repositoryEvidence, topics } = require("../scripts/repository-evidence");

function repositoryEvidenceTool(repository, token) {
  return {
    name: "read_repository_evidence",
    description: "Read current repository evidence when relevant. Keep private data and alert details out of public tickets.",
    parameters: z.object({ topic: z.enum(topics) }),
    async execute({ topic }) {
      const data = await repositoryEvidence(repository, token, topic);
      if (Array.isArray(data.items)) {
        while (data.items.length && JSON.stringify(data).length > 64000) {
          data.status = "truncated";
          data.items.length = Math.floor(data.items.length / 2);
        }
      }
      return JSON.stringify(data).length <= 64000 ? data : { status: "size limit" };
    },
  };
}

module.exports = { repositoryEvidenceTool };
