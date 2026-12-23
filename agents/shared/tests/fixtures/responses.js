"use strict";

const usage = { input_tokens: 101, output_tokens: 15, total_tokens: 116,
  output_tokens_details: { reasoning_tokens: 2 }, input_tokens_details: { cached_tokens: 0 } };

function response(item, status = "completed", tokens = usage) {
  const output = [item].flat();
  const result = {
    id: "resp_fixture", created_at: 1, status, object: "response", model: "gpt-6-luna", output,
    usage: tokens,
  };
  const events = [];
  const add = (type, data) => events.push({ type, sequence_number: events.length, ...data });
  add("response.created", { response: { ...result, output: [], status: "in_progress" } });
  output.forEach((item, output_index) => {
    const at = { output_index, item_id: item.id };
    add("response.output_item.added", { output_index, item: { ...item, status: "in_progress",
      arguments: item.arguments && "", content: item.content && [] } });
    if (item.type === "function_call") {
      add("response.function_call_arguments.delta", { ...at, delta: item.arguments });
      add("response.function_call_arguments.done", { ...at, arguments: item.arguments });
    }
    if (item.type === "message") {
      const text = item.content[0].text;
      add("response.output_text.delta", { ...at, content_index: 0, delta: text });
      add("response.output_text.done", { ...at, content_index: 0, text });
    }
    add("response.output_item.done", { output_index, item });
  });
  add("response." + status, { response: result });
  return new Response(events.map(event => "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n").join(""),
    { headers: { "content-type": "text/event-stream" } });
}

function message(text) {
  return { type: "message", role: "assistant", status: "completed", id: "msg_fixture",
    content: [{ type: "output_text", annotations: [], text }] };
}

function call(name, args, id = name) {
  return { type: "function_call", name: "jv_" + name, id: "fc_" + id, call_id: "call_" + id,
    arguments: JSON.stringify(args), status: "completed" };
}

// Exercise the production provider and MCP paths without requiring Docker for every unit test.
async function simulateOpenCode({ prompt }, handleRequest) {
  async function rpc(method, params) {
    const reply = await handleRequest("/mcp", JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
    return (await reply.json()).result;
  }
  const list = await rpc("tools/list", {});
  const tools = list.tools.map(tool => ({ type: "function", name: "jv_" + tool.name, parameters: tool.inputSchema }));
  const input = [{ type: "message", role: "user", content: prompt }];
  while (true) {
    const result = await handleRequest("/v1/responses", JSON.stringify({ input, tools }));
    const data = (await result.text()).trim().split("\n").at(-1);
    const { output } = JSON.parse(data.slice(6)).response;
    const action = output.find(item => item.type === "function_call");
    if (!action) return;
    const resultOfCall = await rpc("tools/call", { name: action.name.replace(/^jv_/, ""), arguments: JSON.parse(action.arguments) });
    input.push(...output, { type: "function_call_output", call_id: action.call_id, output: resultOfCall.content[0].text });
  }
}

module.exports = { response, message, call, simulateOpenCode };
