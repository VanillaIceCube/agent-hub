"use strict";

const { limits, reviewers, triage, roles } = require("../../agents/shared/core/scripts/policy");
// Operator process behind TLS. Holds upstream credentials, never a GitHub token.
// Only reservation metadata and usage counters enter SQLite. Discussion stays on GitHub.
const { DatabaseSync } = require("node:sqlite");
const http = require("node:http");
const { createHash } = require("node:crypto");
const path = require("node:path");
const { validateTarget, knownRepository, repositories, owner } = require("../../agents/shared/core/scripts/judeverse");

function check(ok) {
  if (!ok) throw new Error("Review request denied");
}

const positive = n => Number.isSafeInteger(n) && n > 0;
function openLedger(path) {
  const db = new DatabaseSync(path, { timeout: 3000 });
  db.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, role TEXT, scope TEXT, mode TEXT, start INTEGER, closed INTEGER DEFAULT 0, ready INTEGER DEFAULT 0)');
  db.exec('CREATE TABLE IF NOT EXISTS calls (session TEXT, stamp INTEGER, cost INTEGER, usage TEXT, fingerprint TEXT, UNIQUE(session, fingerprint))');
  db.exec('CREATE TABLE IF NOT EXISTS slots (scope TEXT, kind TEXT, key TEXT, role TEXT, target TEXT, comment INTEGER, digest TEXT, PRIMARY KEY(scope,kind,key))');
  db.exec('CREATE TABLE IF NOT EXISTS threads (scope TEXT, key TEXT, batch TEXT, turn INTEGER, parent TEXT, transfer INTEGER, material INTEGER, location TEXT, PRIMARY KEY(scope,key), UNIQUE(scope,parent))');
  return db;
}

function transact(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function startSession({ one, run }, policy, id, role, data, now) {
  const { target, mode, run: runId, attempt, started } = data;
  const isTriage = triage.includes(role);
  if (isTriage) {
    check(mode === "triage" && knownRepository(target.repository, target.id) &&
      /^[a-f0-9]{64}$/.test(target.digest));
  } else {
    validateTarget(target);
    check(["standard", "preview", "deep", "reply"].includes(mode));
  }
  check(data.role === role && positive(started) && started <= now + 5000 && now - started < limits.reviewMs);
  if (isTriage || mode === "standard") check(target.run === runId && target.attempt === attempt);
  check(policy.repositories.includes(target.repository) && policy.modes.includes(mode) &&
    policy[mode] &&
    id === [role, runId, attempt].join(".") && positive(runId) && positive(attempt));
  const scope = isTriage ? [target.id, role, target.digest].join("/") : [target.id, target.pr, target.head].join("/");
  if (mode === "preview") {
    check(!one("SELECT 1 FROM sessions WHERE mode='preview' AND closed=0 AND start>?", now - limits.reviewMs));
  }
  run("INSERT INTO sessions(id,role,scope,mode,start) VALUES(?,?,?,?,?)", id, role, scope, mode, started);
  return { scope };
}

function reserveCall({ one, run }, policy, { id, role, mode, start }, usage, fingerprint, now) {
  check(typeof fingerprint === "string" && fingerprint.length > 0);
  const { ceiling, perRun, perRole, day, month } = policy[mode];
  check([ceiling, perRun, perRole, day, month].every(positive));
  const date = new Date(now);
  const midnight = date.setUTCHours(0, 0, 0, 0);
  const first = date.setUTCDate(1);
  const spent = one(`SELECT SUM(cost) AS month,
    SUM(CASE WHEN stamp >= ? THEN cost ELSE 0 END) AS day,
    SUM(CASE WHEN role = ? THEN cost ELSE 0 END) AS persona
    FROM calls JOIN sessions ON session = id WHERE stamp >= ?`, midnight, role, first);
  check(usage.count < limits.modelCalls && usage.total + ceiling <= perRun && spent.persona + ceiling <= perRole &&
    spent.day + ceiling <= day && spent.month + ceiling <= month);
  const entry = run("INSERT INTO calls(session,stamp,cost,fingerprint) VALUES(?,?,?,?)", id, now, ceiling, fingerprint);
  return { entry: entry.lastInsertRowid, remaining: limits.reviewMs - (now - start) };
}

function discussion({ one, run, all }, { id, role, mode, scope, ready }, action, data, now) {
  check(mode === "standard" || mode === "reply");
  // Readiness and delivery belong to this attempt. Reservations survive reruns on the same head.
  const batch = id.slice(role.length);
  const count = kind => one("SELECT COUNT(*) AS n FROM slots WHERE scope=? AND kind=?", scope, kind).n;
  const messages = () => all(`SELECT s.*, t.turn, t.parent, t.transfer, t.material, t.location
    FROM slots s JOIN threads t USING(scope,key)
    WHERE s.scope=? AND t.batch=? AND s.kind IN ('ask','answer') AND s.comment IS NOT NULL`, scope, batch);
  const consultation = id + "." + ready;
  if (action === "consultation") {
    check(mode === "standard" && ready && messages().some(s =>
      s.kind === "ask" && s.target === role && s.turn === ready));
    if (count("consult") >= limits.consultations) return { granted: false };
    const result = run("INSERT OR IGNORE INTO slots(scope,kind,key,role) VALUES(?,'consult',?,?)", scope, consultation, role);
    return { granted: result.changes === 1 };
  }
  if (action === "claim") {
    const { kind, key, to } = data;
    check(["ask", "answer", "reply"].includes(kind) && /^[a-f0-9]{64}$/.test(key));
    check((mode === "reply") === (kind === "reply"));
    check(count(kind) < (kind === "reply" ? limits.humanReplies : limits.questions));
    if (kind === "ask") {
      const { turn, parent, transfer, material, location } = data;
      check(turn === ready + 1 && turn <= limits.rounds && reviewers.includes(to) && to !== role &&
        typeof transfer === "boolean" && typeof material === "boolean" && /^[a-f0-9]{64}$/.test(location));
      // Only rounds with a question consume the shared allowance, including on a new attempt.
      check(one("SELECT 1 FROM threads WHERE scope=? AND batch=? AND turn=?", scope, batch, turn) ||
        one("SELECT COUNT(*) AS n FROM (SELECT DISTINCT batch,turn FROM threads WHERE scope=?)", scope).n < limits.rounds);
      if (turn === 1) check(parent === null);
      else check(messages().some(s => s.kind === "answer" && s.key === parent && s.role === role &&
        s.turn === turn - 1 && s.location === location));
      if (transfer) {
        // A clarification may go back to its author. Ownership cannot circle back.
        check(!one(`WITH RECURSIVE chain(person) AS (
          SELECT ? UNION SELECT s.target FROM slots s JOIN threads t USING(scope,key)
          JOIN chain c ON s.role=c.person WHERE s.scope=? AND s.kind='ask' AND t.transfer=1
        ) SELECT 1 FROM chain WHERE person=?`, to, scope, role));
      }
      run("INSERT INTO threads(scope,key,batch,turn,parent,transfer,material,location) VALUES(?,?,?,?,?,?,?,?)",
        scope, key, batch, turn, parent, Number(transfer), Number(material), location);
    }
    if (kind === "answer") {
      check(one("SELECT 1 FROM slots WHERE scope=? AND kind='consult' AND key=?", scope, consultation) &&
        messages().some(s => s.kind === "ask" && s.key === key && s.target === role && s.turn === ready));
    }
    run("INSERT INTO slots(scope,kind,key,role,target) VALUES(?,?,?,?,?)", scope, kind, key, role, to || null);
    return { granted: true };
  }
  if (action === "record") {
    check(mode === "standard" && ["ask", "answer"].includes(data.kind));
    check(one("SELECT 1 FROM threads WHERE scope=? AND key=? AND batch=?", scope, data.key, batch));
    check(positive(data.comment) && /^[a-f0-9]{64}$/.test(data.digest));
    check(run("UPDATE slots SET comment=?, digest=? WHERE scope=? AND kind=? AND key=? AND role=? AND comment IS NULL",
      data.comment, data.digest, scope, data.kind, data.key, role).changes === 1);
    return {};
  }
  check(mode === "standard");
  if (action === "discussion") return { slots: messages() };
  const { turn } = data;
  check(action === "ready" && positive(turn) && turn <= limits.rounds && (turn === ready || turn === ready + 1));
  run("UPDATE sessions SET ready=? WHERE id=?", turn, id);
  return {
    ready: one("SELECT COUNT(*) AS n FROM sessions WHERE scope=? AND mode='standard' AND id=role || ? AND ready>=? AND start>?",
      scope, batch, turn, now - limits.reviewMs).n,
    slots: messages(),
  };
}

function control(db, policy, id, role, action, data, now = Date.now()) {
  const sql = {
    one: (query, ...args) => db.prepare(query).get(...args),
    run: (query, ...args) => db.prepare(query).run(...args),
    all: (query, ...args) => db.prepare(query).all(...args),
  };
  // Eligibility, spending and discussion reservations must be decided under the same write lock.
  return transact(db, () => {
    check(roles.includes(role) && policy.enabled === true && Number.isFinite(policy.expires) && now < policy.expires);
    if (action === "begin") return startSession(sql, policy, id, role, data, now);

    const session = sql.one("SELECT * FROM sessions WHERE id=? AND role=?", id, role);
    check(session && !session.closed && now - session.start < limits.reviewMs && policy.modes.includes(session.mode));
    const usage = sql.one("SELECT COUNT(*) AS count, SUM(usage IS NULL) AS pending, SUM(cost) AS total FROM calls WHERE session=?", id);
    check(!usage.pending);
    if (action === "reserve") return reserveCall(sql, policy, session, usage, data.fingerprint, now);
    if (action === "finish") {
      check(usage.count > 0);
      sql.run("UPDATE sessions SET closed=1 WHERE id=?", id);
      return { calls: usage.count, reservedMicroUSD: usage.total, elapsedMs: now - session.start };
    }
    return discussion(sql, session, action, data, now);
  });
}

function settle(db, entry, response, policy) {
  const u = response.usage;
  const cached = u?.input_tokens_details?.cached_tokens;
  const reasoning = u?.output_tokens_details?.reasoning_tokens;
  check(response.status === "completed" && response.model === policy.model && response.service_tier === "default" &&
    [u?.input_tokens, u?.output_tokens, cached, reasoning].every(v => Number.isSafeInteger(v) && v >= 0) &&
    cached <= u.input_tokens && reasoning <= u.output_tokens);
  // Keep the approved worst-case reservation charged until operator reconciliation.
  const usage = { input: u.input_tokens, cached, output: u.output_tokens, reasoning,
    cacheWrites: u.input_tokens_details.cache_write_tokens ?? null, billed: null };
  check(db.prepare("UPDATE calls SET usage=? WHERE rowid=? AND usage IS NULL").run(JSON.stringify(usage), entry).changes === 1);
}

async function inference({ db, policy, id, role, data, send = fetch }) {
  check(policy.model === "gpt-6-luna" && data.model === policy.model && positive(policy.outputTokens) &&
    !data.background && !data.previous_response_id && !data.conversation &&
    (data.tools || []).every(tool => ["function", "custom"].includes(tool.type)));
  const body = JSON.stringify({ ...data, service_tier: "default", store: false,
    max_output_tokens: policy.outputTokens, stream: true });
  const fingerprint = createHash("sha256").update(body).digest("hex");
  const { entry, remaining } = control(db, policy, id, role, "reserve", { fingerprint });
  const upstream = await send("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: "Bearer " + policy.keys[role].openai,
      "OpenAI-Project": policy.project, "Content-Type": "application/json" },
    body, redirect: "error", signal: AbortSignal.timeout(Math.min(remaining, 120000)),
  });
  check(upstream.ok);
  // Buffer bounded output until accounting succeeds. An interrupted stream poisons this session.
  let size = 0;
  const chunks = [];
  for await (const chunk of upstream.body) {
    size += chunk.length;
    check(size <= 8000000);
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  const completed = text.split(/\r?\n/)
    .filter(line => line.startsWith("data:") && line.includes("response.completed"))
    .map(line => JSON.parse(line.slice(5))).find(event => event.type === "response.completed")?.response;
  check(completed);
  settle(db, entry, completed, policy);
  return text;
}

function gateway(db, policy) {
  return http.createServer(async (req, res) => {
    try {
      const [, key, run, attempt] = /^Bearer ([a-zA-Z0-9_-]{32,})\.(\d+)\.(\d+)$/.exec(req.headers.authorization) || [];
      const role = roles.find(name => key && policy.keys[name]?.gateway === key);
      check(role && req.method === "POST");
      const id = [role, run, attempt].join(".");
      const parts = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        check(size <= 4000000);
        parts.push(chunk);
      }
      const data = JSON.parse(Buffer.concat(parts).toString("utf8"));
      const action = req.url.slice(1);
      if (["begin", "claim", "record", "ready", "discussion", "consultation", "finish"].includes(action)) {
        const result = control(db, policy, id, role, action, data);
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
        return;
      }
      check(["responses", "v1/responses"].includes(action));
      const text = await inference({ db, policy, id, role, data });
      res.writeHead(200, { "content-type": "text/event-stream" }).end(text);
    } catch {
      res.writeHead(403).end('{"error":"Review denied or accounting unavailable"}');
    }
  });
}

function validatePolicy(config) {
  const allowed = (items, choices) => Array.isArray(items) && items.length > 0 &&
    new Set(items).size === items.length && items.every(item => choices.includes(item));
  check(config.enabled === true && positive(config.expires) && config.expires > Date.now());
  check(typeof config.database === "string" && path.isAbsolute(config.database));
  check(config.model === "gpt-6-luna" && positive(config.outputTokens) &&
    typeof config.project === "string" && /^\S+$/.test(config.project));
  check(allowed(config.repositories, repositories.map(repo => owner + "/" + repo)));
  check(allowed(config.modes, ["standard", "preview", "deep", "reply", "triage"]));

  const active = Object.keys(config.keys);
  check(allowed(active, roles));
  if (config.modes.includes("standard")) check(reviewers.every(role => active.includes(role)));
  if (config.modes.includes("triage")) check(triage.some(role => active.includes(role)));
  if (config.modes.some(mode => mode !== "triage")) check(reviewers.some(role => active.includes(role)));
  const tokens = new Set();
  for (const role of active) {
    const { gateway, openai } = config.keys[role];
    check(typeof gateway === "string" && /^[a-zA-Z0-9_-]{32,}$/.test(gateway) && !gateway.startsWith("sk-"));
    check(typeof openai === "string" && /^\S+$/.test(openai));
    tokens.add(gateway);
    tokens.add(openai);
  }
  check(tokens.size === active.length * 2);
  for (const mode of config.modes) {
    const { ceiling, perRun, perRole, day, month } = config[mode];
    check([ceiling, perRun, perRole, day, month].every(positive));
    check(ceiling <= Math.min(perRun, perRole, day, month));
  }
  for (const field of ["perRole", "day", "month"]) {
    check(new Set(config.modes.map(mode => config[mode][field])).size === 1);
  }
}

if (require.main === module) {
  try {
    const checkOnly = process.argv[2] === "--check";
    check(process.argv.length === (checkOnly ? 3 : 2));
    const config = JSON.parse(require("node:fs").readFileSync(process.env.REVIEW_POLICY, "utf8"));
    validatePolicy(config);
    if (checkOnly) console.log("Policy validated offline. Credentials and connectivity remain untested.");
    else gateway(openLedger(config.database), config).listen(8787, "127.0.0.1");
  } catch {
    // A JSON parse error can include part of a credential.
    console.error("Check the gateway arguments, REVIEW_POLICY and ledger configuration.");
    process.exitCode = 1;
  }
}

module.exports = { openLedger, control, settle, inference, gateway, validatePolicy };
