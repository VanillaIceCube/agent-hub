"use strict";

function response(item, status = "completed") {
  return Response.json({
    id: "resp_fixture", created_at: 1, status, object: "response", model: "gpt-6-luna", output: [item].flat(),
    usage: { input_tokens: 101, output_tokens: 15, total_tokens: 116,
      output_tokens_details: { reasoning_tokens: 2 }, input_tokens_details: { cached_tokens: 0 } },
  });
}

function message(text) {
  return { type: "message", role: "assistant", status: "completed", id: "msg_fixture",
    content: [{ type: "output_text", annotations: [], text }] };
}

function call(name, args, id = name) {
  return { type: "function_call", name, id: "fc_" + id, call_id: "call_" + id,
    arguments: JSON.stringify(args), status: "completed" };
}

module.exports = { response, message, call };
