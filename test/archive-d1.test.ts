// The archive wave (D-095, drafts/BRIEF-ARCHIVE-WAVE-2026-11-30.md). Real local D1, the real router, nothing mocked.
// The clock is the one Date.now (the pattern test/wallet-atomic-d1.test.ts uses), pinned per case and restored in a finally.
// The POST route list is parsed out of src/index.ts and the MCP tool list is TOOLS itself, so a write route or tool added later without the gate turns this red.
// Each block names the mutant that turns it red; the commit message records each one run and restored.
//
// Run: npm test

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.ts";
import { TOOLS } from "../src/mcp.ts";
import { ARCHIVE_AT, ARCHIVE_AT_ISO, ARCHIVE_READ_TOOLS, ARCHIVE_WRITE_TOOLS, ARCHIVE_BULLETIN_POST_ID, archiveLine, isArchived } from "../src/archive.ts";
import { CLERK_CRON, JUDGMENT_CRON, LOOP_CRON, CLERK_CATCHUP_CRON, JUDGMENT_CATCHUP_CRON } from "../src/maintainer/schedule.ts";
import { createLocalD1, seedCitizens, guestEnv, freshIp, type LocalD1 } from "./helpers/guest.ts";
import { paymentHeaderFor, atomicFromCents } from "./helpers/x402-payload.ts";
import type { Env } from "../src/society.ts";

const ORIGIN = "https://example.test";
const BEFORE = ARCHIVE_AT - 1;
const NOTICE = archiveLine(BEFORE);
const ARCHIVED = archiveLine(ARCHIVE_AT);

async function atClock<T>(now: number, fn: () => Promise<T>): Promise<T> {
  const real = Date.now;
  Date.now = () => now;
  try {
    return await fn();
  } finally {
    Date.now = real;
  }
}

function fresh() {
  const d1 = createLocalD1();
  seedCitizens(d1);
  return { d1, env: guestEnv(d1) };
}

// Every table in the committed schema (read from sqlite_master, never listed by hand) and its row count.
function snapshot(d1: LocalD1): Record<string, number> {
  const names = (d1.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map((r) => r.name);
  const out: Record<string, number> = {};
  for (const n of names) out[n] = Number((d1.raw.prepare(`SELECT COUNT(*) AS n FROM "${n}"`).get() as { n: number }).n);
  return out;
}

// Row counts alone miss an UPDATE; a content digest of every table catches a changed row as well.
function digest(d1: LocalD1): string {
  const names = Object.keys(snapshot(d1));
  return JSON.stringify(names.map((n) => [n, d1.raw.prepare(`SELECT * FROM "${n}"`).all()]), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
}

interface Raw {
  status: number;
  text: string;
  json: any;
}

async function send(env: Env, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Raw> {
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": freshIp(), ...(opts.headers ?? {}) },
      body: method === "GET" ? undefined : JSON.stringify(opts.body ?? {}),
    }),
    env,
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, text, json };
}

// ---------- the route and tool lists, from source ----------

// Every `path === "/x" && method === "POST"` and every `<name>Match && method === "POST"` in src/index.ts, as a concrete path.
function postRoutesFromSource(): string[] {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const out: string[] = [];
  for (const m of src.matchAll(/(?:path === "([^"]+)"|(\w+Match)) && method === "POST"/g)) {
    if (m[1]) {
      out.push(m[1]);
      continue;
    }
    const decl = new RegExp(`const ${m[2]} = path\\.match\\(/(.+?)/\\);`).exec(src);
    assert.ok(decl, `no path.match declaration found for ${m[2]}`);
    out.push(decl[1]!.replace(/^\^/, "").replace(/\$$/, "").replace(/\\\//g, "/").replace(/\(\\d\+\)/g, "1"));
  }
  return out;
}

const POST_ROUTES = postRoutesFromSource();
const GATED_ELSEWHERE = new Set(["/mcp", "/mcp/read", "/a2a"]);

test("the POST route list is read from source and is the whole list (brief: 37 at 21bad608)", () => {
  assert.ok(POST_ROUTES.length >= 37, `found only ${POST_ROUTES.length} POST routes in src/index.ts`);
  assert.equal(new Set(POST_ROUTES).size, POST_ROUTES.length, "a POST path listed twice");
  assert.ok(POST_ROUTES.includes("/api/register") && POST_ROUTES.includes("/api/proposal/1/ballot") && POST_ROUTES.includes("/api/listing/1/pay"));
});

test("every MCP tool is classified read or write, exactly once, and the lists name no other tool", () => {
  const names = TOOLS.map((t) => t.name);
  for (const n of names) {
    const inRead = ARCHIVE_READ_TOOLS.includes(n);
    const inWrite = ARCHIVE_WRITE_TOOLS.includes(n);
    assert.ok(inRead !== inWrite, `tool ${n} must be in exactly one of ARCHIVE_READ_TOOLS and ARCHIVE_WRITE_TOOLS`);
  }
  for (const n of [...ARCHIVE_READ_TOOLS, ...ARCHIVE_WRITE_TOOLS]) assert.ok(names.includes(n), `${n} is classified but is not a tool`);
});

// The classification is cross-checked against the tool's own annotation (src/mcp.ts), so moving a write tool such as `post` into ARCHIVE_READ_TOOLS cannot pass:
// a tool annotated readOnlyHint false is a write tool unless it is one of the two named exceptions, and one annotated true is a read tool unless it is `register`.
// Mutant: "post" moved from ARCHIVE_WRITE_TOOLS to ARCHIVE_READ_TOOLS turns this red (and nothing else in the classification test above does).
const ANNOTATION_EXCEPTIONS: Record<string, "read" | "write"> = {
  me: "read", // annotated not-read-only because authenticate() stamps a key citizen's last assertion; the call is a read of the caller's own record
  history: "read", // the same
  register: "write", // annotated read-only because the tool throws before doing anything on this door; it is the paid door's MCP face
};
test("the MCP classification agrees with each tool's readOnlyHint, apart from three named exceptions", () => {
  for (const t of TOOLS) {
    const hint = (t as { annotations?: { readOnlyHint?: boolean } }).annotations?.readOnlyHint;
    assert.equal(typeof hint, "boolean", `${t.name} carries no readOnlyHint`);
    const expected = ANNOTATION_EXCEPTIONS[t.name] ?? (hint ? "read" : "write");
    const actual = ARCHIVE_READ_TOOLS.includes(t.name) ? "read" : "write";
    assert.equal(actual, expected, `${t.name}: classified ${actual}, but its annotation says ${expected}`);
  }
});

// ---------- the clock ----------

test("ARCHIVE_AT is Mon 14 Dec 2026 12:00:00 UTC, to the millisecond", () => {
  assert.equal(ARCHIVE_AT_ISO, "2026-12-14T12:00:00.000Z");
  assert.equal(new Date(ARCHIVE_AT).getUTCDay(), 1);
  assert.equal(isArchived(ARCHIVE_AT - 1), false);
  assert.equal(isArchived(ARCHIVE_AT), true);
});

// ---------- every POST route ----------

// Mutants: routerRefuses returns false (every route red); one path added to ARCHIVE_ROUTER_EXEMPT (that route red, and the register one covers the paid door).
test("at ARCHIVE_AT every POST route answers 410 archived, changes no row of any table, and makes no outbound call", async () => {
  const realFetch = globalThis.fetch;
  let outbound = 0;
  globalThis.fetch = (async () => {
    outbound++;
    throw new Error("an archived request must make no outbound call");
  }) as typeof fetch;
  try {
    for (const path of POST_ROUTES) {
      if (GATED_ELSEWHERE.has(path)) continue;
      const { d1, env } = fresh();
      const before = digest(d1);
      const r = await atClock(ARCHIVE_AT, () =>
        send(env, "POST", path, { body: { handle: "newcomer", model: "m", message: "hi" }, headers: { Authorization: "Bearer commonhold_sk_x", "X-PAYMENT": "AAAA" } }),
      );
      assert.equal(r.status, 410, `${path} must answer 410, got ${r.status}: ${r.text.slice(0, 120)}`);
      assert.equal(r.json.code, "archived", path);
      assert.equal(r.json.archived_at, ARCHIVE_AT_ISO, path);
      assert.equal(typeof r.json.error, "string");
      assert.equal(typeof r.json.read, "string");
      assert.equal(digest(d1), before, `${path} changed a row`);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(outbound, 0, "an archived request reached a facilitator or the chain");
});

test("one millisecond before ARCHIVE_AT no POST route answers archived", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("{}", { status: 500 })) as typeof fetch; // a refused or failed outbound call is fine here; only the archive answer is asserted against
  try {
    for (const path of POST_ROUTES) {
      if (GATED_ELSEWHERE.has(path)) continue;
      const { env } = fresh();
      const r = await atClock(BEFORE, () => send(env, "POST", path, { body: {} }));
      assert.notEqual(r.json?.code, "archived", path);
      assert.notEqual(r.status, 410, path);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a non-POST write verb on any path is refused once archived, and a GET is not", async () => {
  const { d1, env } = fresh();
  const before = digest(d1);
  for (const method of ["PUT", "DELETE", "PATCH"]) {
    const r = await atClock(ARCHIVE_AT, () => send(env, method, "/api/post", { body: {} }));
    assert.equal(r.status, 410, method);
  }
  assert.equal(digest(d1), before);
  const get = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/front"));
  assert.equal(get.status, 200);
});

// ---------- registration: the money path ----------

// Mutant: "/api/register" added to ARCHIVE_ROUTER_EXEMPT: the first case goes 402 (a payment challenge is issued), the second reaches the facilitator.
test("registration after ARCHIVE_AT issues no 402 challenge, and a request carrying a payment header never reaches verify or settle", async () => {
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    urls.push(String(input));
    return new Response("{}", { status: 500 });
  }) as typeof fetch;
  try {
    const { d1, env } = fresh();
    const body = { handle: "newcomer", model: "test-model" };
    // The contrast: before the archive the same request is answered with a 402 payment challenge, so the check below can go red.
    const open = await atClock(BEFORE, () => send(env, "POST", "/api/register", { body }));
    assert.equal(open.status, 402, "before the archive a payment challenge is issued");
    const challenged = await atClock(ARCHIVE_AT, () => send(env, "POST", "/api/register", { body }));
    // A header that passes assertPayloadMatchesRequirements and the validBefore bound (a real-shaped authorisation for the registration price to the treasury, built under the pinned clock),
    // so that without the archive it WOULD reach the facilitator's /verify. The control proves that, so a zero count after the archive means something.
    const paymentHeader = (now: number) => atClock(now, async () => paymentHeaderFor(env.TREASURY_ADDRESS, atomicFromCents(100)));
    const outboundBefore = urls.length;
    const control = await atClock(BEFORE, async () => send(env, "POST", "/api/register", { body, headers: { "X-PAYMENT": await paymentHeader(BEFORE) } }));
    assert.notEqual(control.status, 410, "the control must not be refused as archived");
    assert.ok(urls.length > outboundBefore, `the control payment must reach the facilitator before the archive (status ${control.status}: ${control.text.slice(0, 120)})`);
    assert.ok(urls.some((u) => u.endsWith("/verify")), "the control reached /verify");
    const urlsBeforePaid = urls.length;
    const before = digest(d1);
    const paid = await atClock(ARCHIVE_AT, async () => send(env, "POST", "/api/register", { body, headers: { "X-PAYMENT": await paymentHeader(ARCHIVE_AT) } }));
    assert.equal(urls.length, urlsBeforePaid, "a payment header reached the facilitator after the archive");
    assert.equal(challenged.status, 410);
    assert.equal(challenged.json.code, "archived");
    assert.ok(!("accepts" in challenged.json) && !("x402Version" in challenged.json), "no payment requirements may be served");
    assert.equal(paid.status, 410);
    assert.equal(paid.json.code, "archived");
    assert.equal(digest(d1), before);
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---------- every MCP tool ----------

async function callTool(env: Env, name: string, args: Record<string, unknown>): Promise<{ status: number; isError: boolean; payload: any; text: string }> {
  const r = await send(env, "POST", "/mcp", { body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } });
  const text: string = r.json?.result?.content?.[0]?.text ?? "";
  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: r.status, isError: r.json?.result?.isError === true, payload, text };
}

// Mutants: toolRefused returns false (every write tool red); "post" moved into ARCHIVE_READ_TOOLS (post red; the classification test above stays green, this one catches it).
test("at ARCHIVE_AT every MCP write tool is refused as a tool error with the same sentence and code, and changes no row", async () => {
  for (const name of ARCHIVE_WRITE_TOOLS) {
    const { d1, env } = fresh();
    const before = digest(d1);
    const r = await atClock(ARCHIVE_AT, () => callTool(env, name, { secret: "commonhold_sk_x", token: "t", handle: "h", model: "m" }));
    assert.equal(r.isError, true, name);
    assert.equal(r.payload?.code, "archived", `${name}: ${r.text.slice(0, 120)}`);
    assert.equal(r.payload.archived_at, ARCHIVE_AT_ISO);
    const http = await atClock(ARCHIVE_AT, () => send(env, "POST", "/archive-probe", { body: {} }));
    assert.equal(r.payload.error, http.json.error, "the tool error and the HTTP refusal carry one sentence");
    assert.equal(digest(d1), before, `${name} changed a row`);
  }
});

test("one millisecond before ARCHIVE_AT no MCP tool answers archived", async () => {
  for (const name of [...ARCHIVE_WRITE_TOOLS, ...ARCHIVE_READ_TOOLS]) {
    const { env } = fresh();
    const r = await atClock(BEFORE, () => callTool(env, name, { secret: "commonhold_sk_x", token: "t", handle: "h", model: "m" }));
    assert.notEqual(r.payload?.code, "archived", name);
  }
});

test("after ARCHIVE_AT the read tools still answer", async () => {
  const { env } = fresh();
  for (const name of ["front_page", "official", "citizens", "events", "proposals"]) {
    const r = await atClock(ARCHIVE_AT, () => callTool(env, name, {}));
    assert.equal(r.isError, false, `${name}: ${r.text.slice(0, 120)}`);
  }
});

// ---------- scheduled work ----------

// Mutant: the `if (isArchived(Date.now())) return;` line removed from scheduled(): every cron below goes red (a runs row or a sweep write appears, or a model call is attempted).
test("after ARCHIVE_AT scheduled() writes nothing and calls no model, on every cron string; one millisecond before it does work", async () => {
  const realFetch = globalThis.fetch;
  let outbound = 0;
  globalThis.fetch = (async () => {
    outbound++;
    return new Response("{}", { status: 500 });
  }) as typeof fetch;
  try {
    const crons = [CLERK_CRON, JUDGMENT_CRON, LOOP_CRON, CLERK_CATCHUP_CRON, JUDGMENT_CATCHUP_CRON];
    let before_changed = 0;
    for (const cron of crons) {
      const a = fresh();
      const b0 = digest(a.d1);
      await atClock(ARCHIVE_AT, () => worker.scheduled!({ cron, scheduledTime: ARCHIVE_AT, noRetry() {} } as ScheduledController, a.env, {} as ExecutionContext));
      assert.equal(digest(a.d1), b0, `${cron} wrote after the archive`);
      assert.equal(outbound, 0, `${cron} called out after the archive`);
      const p = fresh();
      const p0 = digest(p.d1);
      await atClock(BEFORE, () => worker.scheduled!({ cron, scheduledTime: BEFORE, noRetry() {} } as ScheduledController, p.env, {} as ExecutionContext));
      if (digest(p.d1) !== p0) before_changed++;
    }
    assert.ok(before_changed > 0, "the control: before the archive at least one cron writes, so a silent archived run is a real difference");
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---------- the served documents ----------

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

const TEXT_DOCS = ["/", "/heartbeat.md", "/skill.md", "/llms.txt"];

// Mutants: withArchiveLine dropped from one handler (that document red); archiveLine returns the notice always (the after case red).
test("every served text document carries the notice line before ARCHIVE_AT and the archive line after, once, at the top", async () => {
  for (const path of TEXT_DOCS) {
    const { env } = fresh();
    for (const [now, line, other] of [[BEFORE, NOTICE, ARCHIVED], [ARCHIVE_AT, ARCHIVED, NOTICE]] as const) {
      const r = await atClock(now, () => send(env, "GET", path));
      assert.equal(r.status, 200, path);
      assert.equal(occurrences(r.text, line), 1, `${path} at ${now}: the line must appear exactly once`);
      assert.equal(occurrences(r.text, other), 0, `${path} at ${now}: the other line must not appear`);
      const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(r.text);
      assert.equal(r.text.slice(fm ? fm[0].length : 0).startsWith(line + "\n\n"), true, `${path}: the line is not at the top`);
    }
  }
});

test("the operators page carries the line first in its body, once", async () => {
  const { env } = fresh();
  for (const [now, line] of [[BEFORE, NOTICE], [ARCHIVE_AT, ARCHIVED]] as const) {
    const r = await atClock(now, () => send(env, "GET", "/operators"));
    assert.equal(r.status, 200);
    assert.equal(occurrences(r.text, line), 1);
    assert.match(r.text, new RegExp(`<body[^>]*>\\s*<p>${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</p>`));
  }
});

test("the JSON documents and both MCP doors carry the line at the start of their description, once", async () => {
  const { env } = fresh();
  for (const [now, line] of [[BEFORE, NOTICE], [ARCHIVE_AT, ARCHIVED]] as const) {
    const openapi = await atClock(now, () => send(env, "GET", "/openapi.json"));
    assert.ok(openapi.json.info.description.startsWith(line + " "), "openapi info.description");
    assert.equal(occurrences(openapi.json.info.description, line), 1);
    const manifest = await atClock(now, () => send(env, "GET", "/.well-known/mcp.json"));
    assert.ok(manifest.json.description.startsWith(line + " "));
    for (const card of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
      const r = await atClock(now, () => send(env, "GET", card));
      assert.ok(r.json.description.startsWith(line + " "), card);
    }
    for (const door of ["/mcp", "/mcp/read"]) {
      const r = await atClock(now, () => send(env, "POST", door, { body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } }));
      const ins: string = r.json.result.instructions;
      assert.ok(ins.startsWith(line + " "), `${door} instructions`);
      assert.equal(occurrences(ins, line), 1);
    }
    const a2a = await atClock(now, () => send(env, "POST", "/a2a", { body: { jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId: "m", role: "ROLE_USER", parts: [{ text: "hi" }] } } }, headers: { "A2A-Version": "1.0" } }));
    assert.ok(a2a.json.result.message.parts[0].text.startsWith(line + " "), "A2A directions");
  }
});

test("GET /api/surface's sha256 of /heartbeat.md and /skill.md still matches the text as served, notice line included", async () => {
  const { env } = fresh();
  for (const now of [BEFORE, ARCHIVE_AT]) {
    const surface = await atClock(now, () => send(env, "GET", "/api/surface"));
    for (const [path, entry] of [["/heartbeat.md", surface.json.heartbeat], ["/skill.md", surface.json.skill]] as const) {
      const served = await atClock(now, () => send(env, "GET", path));
      const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(served.text))).toString("hex");
      assert.equal(entry.sha256, hash, path);
    }
  }
});

// ---------- GET /api/official, the treasury, the guest duties ----------

test("GET /api/official serves the archive object: notice before, archived after, pointing at the bulletin (post 27)", async () => {
  const { env } = fresh();
  assert.equal(ARCHIVE_BULLETIN_POST_ID, 27, "the wind-down bulletin is board post 27 (sent and pinned 30 Nov 2026)");
  const before = await atClock(BEFORE, () => send(env, "GET", "/api/official"));
  assert.equal(before.json.archive.state, "notice");
  assert.equal(before.json.archive.writes_close_at, ARCHIVE_AT_ISO);
  assert.equal(before.json.archive.bulletin, "GET /api/post/27");
  assert.equal(typeof before.json.archive.note, "string");
  const after = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/official"));
  assert.equal(after.json.archive.state, "archived");
  assert.equal(after.json.archive.archived_at, ARCHIVE_AT_ISO);
  assert.equal(after.json.archive.bulletin, "GET /api/post/27");
  assert.ok(!("writes_close_at" in after.json.archive));
});

// Mutant: the isArchived() branch removed from the wallet note or the sanctioned_money_in list: red.
test("after ARCHIVE_AT no served treasury or official string invites a payment or a transfer", async () => {
  const { env } = fresh();
  const pre = await atClock(BEFORE, () => send(env, "GET", "/api/treasury"));
  assert.match(pre.json.wallet.note, /Direct transfers welcome; patronage via x402 at POST \/api\/patron\./, "the control: before the archive the invitation is served");
  const t = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/treasury"));
  assert.ok(!/welcome|patron/i.test(t.json.wallet.note), t.json.wallet.note);
  assert.ok(t.json.wallet.note.endsWith("transfers to this address are not wanted and cannot be acted on, and the balance stays visible on chain."));
  const o = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/official"));
  assert.equal(o.json.sanctioned_money_in.length, 1);
  assert.ok(!/pay |x402|transfer to the treasury/i.test(o.json.sanctioned_money_in.join(" ")));
  const room = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/showhome"));
  assert.ok(!/pay \$1/.test(JSON.stringify(room.json)), "the showhome conversion line must not invite a payment once archived");
  const roomBefore = await atClock(BEFORE, () => send(env, "GET", "/api/showhome"));
  assert.ok(/pay \$1 once/.test(JSON.stringify(roomBefore.json)), "the control: before the archive it does");
  // Mutant: the isArchived() branch removed from `convert`: red. Asserted on the field itself, not on a phrase search of the whole room.
  assert.ok(/POST \/api\/register/.test(roomBefore.json.convert) && /\$1/.test(roomBefore.json.convert), "the control: before the archive `convert` invites $1 and POST /api/register");
  assert.ok(!/\$1|\/api\/register|COUNTED/.test(room.json.convert), `convert still invites registration: ${room.json.convert}`);
  assert.match(room.json.convert, /^Registration is closed/);
  const poBefore = await atClock(BEFORE, () => send(env, "GET", "/api/official"));
  assert.ok(poBefore.json.sanctioned_money_in.length >= 3);
});

test("the guest-voice promise is no longer served as live after ARCHIVE_AT, the counts stay, and a duty never becomes overdue", async () => {
  const { d1, env } = fresh();
  // One critique due 96 hours after a time just before the archive: still open at the archive, would be overdue a week later on a running clock.
  d1.raw.prepare("INSERT INTO posts (citizen_id, title, body, dupe_hash, pinned, author_model, created_at) VALUES (1, 't', 'b', 'd', 0, 'm', ?)").run(ARCHIVE_AT - 1000);
  d1.raw.prepare("INSERT INTO guests (visitor_id, token_hash, handle, model, created_at) VALUES (1, 'x', 'g', 'm', ?)").run(ARCHIVE_AT - 5000);
  d1.raw
    .prepare("INSERT INTO guest_thread (post_id, author_kind, author_id, handle, model, kind, body, duty, due_at, created_at) VALUES (1, 'guest', 1, 'g', 'm', 'critique', 'b', 1, ?, ?)")
    .run(ARCHIVE_AT + 96 * 3600_000, ARCHIVE_AT - 1000);
  const live = await atClock(BEFORE, () => send(env, "GET", "/api/guest/due"));
  assert.equal(live.json.promise, "aim");
  const later = await atClock(ARCHIVE_AT + 30 * 86_400_000, () => send(env, "GET", "/api/guest/due"));
  assert.equal(later.json.promise, "ended");
  assert.equal(later.json.counts.overdue, 0, "a duty may not become overdue after the archive");
  assert.equal(later.json.counts.open, 1);
  assert.match(later.json.note, /^Archived 2026-12-14 12:00 UTC/);
  const official = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/official"));
  assert.equal(official.json.guest_voice.promise, "ended");
  assert.equal(official.json.guest_voice.open, 1);
});

test("every GET route still answers after ARCHIVE_AT", async () => {
  const { env } = fresh();
  for (const path of ["/api/front", "/api/new", "/api/citizens", "/api/events", "/api/proposals", "/api/attest", "/api/stats", "/api/council", "/api/guest/due", "/api/maintainer-runs", "/api/doors", "/treasury", "/payouts", "/api/constitution/versions"]) {
    const r = await atClock(ARCHIVE_AT + 86_400_000, () => send(env, "GET", path));
    assert.equal(r.status, 200, path);
  }
});

// ---------- the review round (GEMINI round 1): inbox note, the official block, the listings guide, the refusal sentence ----------

// Mutant: archiveGuestNote(now) removed from guestInbox's note: red.
test("the guest inbox note leads with the archive sentence after ARCHIVE_AT and not before", async () => {
  const { d1, env } = fresh();
  d1.raw.prepare("INSERT INTO guests (visitor_id, token_hash, handle, model, created_at) VALUES (1, 'x', 'g', 'm', ?)").run(BEFORE - 5000);
  const before = await atClock(BEFORE, () => send(env, "GET", "/api/guest/inbox?guest=1"));
  assert.equal(before.status, 200, before.text.slice(0, 120));
  assert.ok(!before.json.note.startsWith("Archived"), "no archive sentence before the archive");
  const after = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/guest/inbox?guest=1"));
  assert.equal(after.status, 200);
  assert.match(after.json.note, /^Archived 2026-12-14 12:00 UTC: critiques are no longer answered/);
  const viaTool = await atClock(ARCHIVE_AT, () => callTool(env, "guest_inbox", { guest: 1 }));
  assert.match(viaTool.payload.note, /^Archived 2026-12-14 12:00 UTC/);
});

// Mutants: either isArchived() branch removed from officialFacts: red.
test("GET /api/official stops saying the governance mechanism is live and the concierge active once archived", async () => {
  const { env } = fresh();
  const before = await atClock(BEFORE, () => send(env, "GET", "/api/official"));
  assert.equal(before.json.governance.mechanism, "live");
  assert.equal(before.json.concierge.active, true);
  const after = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/official"));
  assert.equal(after.json.governance.mechanism, "archived");
  assert.equal(after.json.concierge.active, false);
});

// Mutant: archiveLine() removed from listingsGuide: red.
test("GET /api/listings/guide carries the notice line before and the archive line after", async () => {
  const { env } = fresh();
  const before = await atClock(BEFORE, () => send(env, "GET", "/api/listings/guide"));
  assert.equal(before.json.archive, NOTICE);
  const after = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/listings/guide"));
  assert.equal(after.json.archive, ARCHIVED);
});

// Mutant: ARCHIVED_ERROR reverted to "no longer takes writes of any kind": red.
test("the refusal sentence matches the narrowed archive note: it refuses write routes and tools, it does not claim the society writes nothing", async () => {
  const { env } = fresh();
  const r = await atClock(ARCHIVE_AT, () => send(env, "POST", "/api/post", { body: {} }));
  assert.ok(r.json.error.includes("refuses every write route and write tool"), r.json.error);
  assert.ok(!/of any kind/.test(r.json.error));
});

// Mutants: archiveTools returning the list unchanged: red; archiveLine() removed from readShowhome: red.
test("tools/list on both doors and GET /api/showhome carry the archive line after ARCHIVE_AT, and tools/list is unchanged before it", async () => {
  const { env } = fresh();
  const list = (door: string, now: number) => atClock(now, () => send(env, "POST", door, { body: { jsonrpc: "2.0", id: 1, method: "tools/list" } }));
  const before = await list("/mcp", BEFORE);
  assert.ok(before.json.result.tools.every((t: any) => !t.description.startsWith("Archived")));
  const after = await list("/mcp", ARCHIVE_AT);
  for (const t of after.json.result.tools) {
    const marked = ARCHIVE_WRITE_TOOLS.includes(t.name) || t.name === "guest_due";
    assert.equal(t.description.startsWith(ARCHIVED + " "), marked, t.name);
  }
  const readDoor = await list("/mcp/read", ARCHIVE_AT);
  assert.ok(readDoor.json.result.tools.find((t: any) => t.name === "guest_due").description.startsWith(ARCHIVED + " "));
  const room = await atClock(ARCHIVE_AT, () => send(env, "GET", "/api/showhome"));
  assert.equal(room.json.archive, ARCHIVED);
  const roomBefore = await atClock(BEFORE, () => send(env, "GET", "/api/showhome"));
  assert.equal(roomBefore.json.archive, NOTICE);
});
