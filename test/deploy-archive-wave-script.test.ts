// scripts/deploy-archive-wave-2026-11-30.ps1 is WRITTEN AND NEVER RUN by this test (no deploy, no wrangler, not even -DryRun, which reads the live worker over HTTP). It is proven here by what can be
// proven without running it: it parses under PowerShell's own parser, is ASCII with LF endings, has none of the repo's PowerShell traps, has the load-bearing step order, no migration, no D1 command,
// a single deploy, step 0a stops on the placeholder before any git or network command, every Select-String literal is in its file, every constant the ride compares against is pinned to the source that
// serves it, L-167 is proven by running the real poll and retry, and the CLOCK GUARD (the script refuses at or after ARCHIVE_AT, by the server's Date header) is proven three ways: its text invariants are
// mutation-proved red (findings() below, applied to the real script and to eleven mutants), its comparison is run for real at the boundary (and its -gt mutant is shown to pass the boundary the real one refuses),
// and Assert-BeforeArchive / Stop-Ride are run for real against a local server whose Date header the test controls.
// Every PowerShell function that reads the worker is RUN FOR REAL against a local HTTP server that wraps the REAL worker handlers (src/index.ts over a real local D1; the harness rewrites the script's $BASE to
// 127.0.0.1, and the test asserts it did), then against altered answers, one per judged item. Those runs read the NOTICE state, so they are skipped from ARCHIVE_AT on (the real worker would then serve the archived state).
// Derived from test/deploy-agent-card-script.test.ts and test/deploy-unserved-cursor-2026-11-27-script.test.ts.
//
// Run: npm test

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { parsePowerShellFile } from "./helpers/ps-parse.ts";
import worker from "../src/index.ts";
import { createLocalD1, seedCitizens, guestEnv, freshIp, type LocalD1 } from "./helpers/guest.ts";
import { ARCHIVE_AT, ARCHIVE_AT_ISO, ARCHIVE_BULLETIN_POST_ID, ARCHIVED_MONEY_NOTE, archiveGuestNote, archiveLine, archiveObject, withArchiveLine } from "../src/archive.ts";
import type { Env } from "../src/society.ts";

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const SCRIPT_PATH = here("../scripts/deploy-archive-wave-2026-11-30.ps1");
const rawScript = readFileSync(SCRIPT_PATH, "utf8");
const script = rawScript.replace(/\r\n/g, "\n");
const strip = (s: string): string => s.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const code = strip(script);
const defsOf = (s: string): string => s.slice(s.indexOf('$ErrorActionPreference = "Stop"'), s.indexOf("# END-OF-DEFINITIONS"));
const defs = defsOf(script);
const pinBlock = script.slice(script.indexOf("# BEGIN-PIN-CHECK"), script.indexOf("# END-PIN-CHECK"));
const ride = script.slice(script.indexOf("# 4. the ride"));
const slice = (from: string, to: string): string => defs.slice(defs.indexOf(from), defs.indexOf(to));

// $LIVE_BASE_COMMIT is 21bad608 in full (the commit the live worker serves). $REVIEWED_COMMIT is the reviewed commit of the archive wave, in full; the hub moves it if a review round changes the code.
const LIVE = "21bad608a35eca8b283e84b81c443613ad299013";
const REVIEWED = "743699ea306c1410ed7d97f07a2fda8521726c41";
const BEFORE = ARCHIVE_AT - 1;
const NOTICE = archiveLine(BEFORE);
const ARCHIVED = archiveLine(ARCHIVE_AT);
const NOT_YET = Date.now() < ARCHIVE_AT;
const SRC = (f: string): string => readFileSync(here(`../src/${f}`), "utf8");

const realFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response("rpc stubbed in test", { status: 500 })) as typeof fetch;
after(() => {
  globalThis.fetch = realFetch;
});

const before = (a: number, b: number, msg: string): void => {
  assert.ok(a >= 0 && b >= 0, `${msg} (both anchors must be present: ${a}, ${b})`);
  assert.ok(a < b, msg);
};
function braceBlock(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  return "";
}
const fnBody = (src: string, name: string): string => {
  const at = src.indexOf(`function ${name}`);
  return at < 0 ? "" : braceBlock(src, src.indexOf("{", at));
};
const lit = (name: string): string => new RegExp(`^\\$${name} = "(.*)"$`, "m").exec(script)![1];
const litSingle = (name: string): string => new RegExp(`^\\$${name} = '(.*)'$`, "m").exec(script)![1];

function runPs(lines: string[]): { code: number | null; out: string } | null {
  const dir = mkdtempSync(join(tmpdir(), "deploy-archive-"));
  try {
    const ps1 = join(dir, "harness.ps1");
    writeFileSync(ps1, lines.join("\r\n"));
    const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1], { encoding: "utf8" });
    if (r.error) return null;
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function runPsAsync(lines: string[]): Promise<{ code: number | null; out: string } | null> {
  const dir = mkdtempSync(join(tmpdir(), "deploy-archive-"));
  const ps1 = join(dir, "harness.ps1");
  writeFileSync(ps1, lines.join("\r\n"));
  return new Promise((resolve) => {
    const child = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1]);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", () => {
      rmSync(dir, { recursive: true, force: true });
      resolve(null);
    });
    child.on("close", (c) => {
      rmSync(dir, { recursive: true, force: true });
      resolve({ code: c, out });
    });
  });
}
const POWERSHELL = spawnSync("powershell", ["-NoProfile", "-Command", "1"], { encoding: "utf8" }).status === 0;
const RES = (label: string, expr: string): string => `Write-Host ("RES ${label} [" + (${expr}) + "]")`;
const resAt = (out: string, label: string): string => new RegExp(`^RES ${label} \\[(.*)\\]\\s*$`, "m").exec(out)?.[1] ?? `<<no RES ${label} line: ${out.slice(0, 700)}>>`;

// ---------- static ----------

test("the script and its test are ASCII only with LF line endings, and the script parses under PowerShell's own parser with zero errors", (t) => {
  assert.equal(/[^\x00-\x7f]/.test(rawScript), false, "ASCII only");
  assert.equal(rawScript.includes("\r"), false, "the script is LF");
  const self = readFileSync(fileURLToPath(import.meta.url), "utf8");
  assert.equal(self.includes("\r"), false, "this test file is LF");
  assert.equal(/[^\x00-\x7f]/.test(self), false, "this test file is ASCII");
  const parsed = parsePowerShellFile(SCRIPT_PATH);
  if (!parsed.available) return t.skip(`${parsed.reason}; the static checks still run`);
  assert.equal(parsed.errors, 0, `parse errors: ${parsed.detail}`);
});

test("no PowerShell traps: one spelling per variable, no `$var:` drive reference, stderr merged only under Continue, no -notmatch over a pipeline", () => {
  const names = new Map<string, Set<string>>();
  for (const m of code.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)) {
    const set = names.get(m[1].toLowerCase()) ?? new Set<string>();
    set.add(m[1]);
    names.set(m[1].toLowerCase(), set);
  }
  assert.deepEqual([...names.values()].filter((s) => s.size > 1).map((s) => [...s].join(" / ")), []);
  assert.equal(/\$(?!env:)[A-Za-z_][A-Za-z0-9_]*:/.test(code.replace(/\$\(/g, "")), false);
  for (const m of code.matchAll(/2>&1/g)) {
    const b = code.slice(0, m.index);
    assert.ok(b.lastIndexOf('$ErrorActionPreference = "Continue"') > b.lastIndexOf('$ErrorActionPreference = "Stop"'));
  }
  assert.equal(/\$\w+\s*\|\s*Where-Object[^\n]*-notmatch/.test(code), false);
  assert.equal(/\$(input|args|matches|host|home|error|pid|pwd|profile)\b/i.test(code.replace(/\$curlArgs/g, "")), false, "no automatic variable is assigned or shadowed");
});

test("the pins and the constants the script holds are the ones in src/archive.ts and the served source: instant, ISO, bulletin, notice line, archived line fragment, money note, guest note, treasury note, official keys", () => {
  assert.match(script, /^\$V6_HASH = "dc5f48213c29bcf844e0fbe7daf1bdb5416b3d57fbd06a8bd03f1061f34092b3"$/m);
  assert.match(script, new RegExp(`^\\$LIVE_BASE_COMMIT = "${LIVE}"$`, "m"));
  assert.match(script, /^\$LIVE_BASE_PLACEHOLDER = "TO-BE-SET-BY-HUB-LIVE-BASE"$/m);
  assert.match(script, new RegExp(`^\\$REVIEWED_COMMIT = "${REVIEWED}"$`, "m"), "the reviewed pin is the reviewed commit in full");
  assert.match(script, /^\$REVIEWED_COMMIT_PLACEHOLDER = "TO-BE-SET-BY-HUB"$/m);
  assert.match(script, /^\$ALLOWED_PATHS_AFTER_REVIEW = @\("scripts\/deploy-archive-wave-2026-11-30\.ps1", "test\/deploy-archive-wave-script\.test\.ts", "docs\/REVIEW-ARCHIVE-WAVE-GATE-2026-11-30\.md"\)$/m);
  assert.match(script, /\[Parameter\(Mandatory = \$true\)\]\[string\]\$ExpectedCommit/);
  assert.match(script, /\[switch\]\$DryRun/);
  // The instant, the ISO text, the bulletin, the lines and the notes: each is the source's own value.
  assert.equal(Number(/^\$ARCHIVE_AT_MS = (\d+)$/m.exec(script)![1]), ARCHIVE_AT, "the instant is src/archive.ts ARCHIVE_AT");
  assert.equal(ARCHIVE_AT, Date.UTC(2026, 11, 14, 12, 0, 0));
  assert.equal(lit("ARCHIVE_AT_ISO"), ARCHIVE_AT_ISO);
  assert.equal(lit("ARCHIVE_BULLETIN"), `GET /api/post/${ARCHIVE_BULLETIN_POST_ID}`);
  assert.equal(lit("NOTICE_LINE"), NOTICE);
  assert.ok(ARCHIVED.startsWith(lit("ARCHIVED_LINE_FRAGMENT")), "the archived-line fragment opens the archived line");
  assert.equal(lit("ARCHIVED_MONEY_NOTE"), ARCHIVED_MONEY_NOTE);
  assert.ok(archiveGuestNote(ARCHIVE_AT).startsWith(lit("GUEST_ARCHIVED_NOTE_START")), "the guest note start opens the archived guest note");
  assert.equal(archiveGuestNote(BEFORE), "", "the guest note is empty before the instant");
  assert.ok(SRC("society.ts").includes(lit("TREASURY_PRE_NOTE")), "the treasury's pre-archive note is in src/society.ts");
  assert.equal(lit("OFFICIAL_ARCHIVE_KEYS"), Object.keys(archiveObject(BEFORE)).sort().join(","), "the notice object's keys are the source's");
  assert.equal(archiveObject(BEFORE).state, "notice");
  assert.equal(archiveObject(BEFORE).writes_close_at, ARCHIVE_AT_ISO);
  assert.equal(lit("NO_CREDENTIALS_PREFIX"), "No credentials. Register first");
  assert.ok(SRC("society.ts").includes(lit("NO_CREDENTIALS_PREFIX")) && SRC("society.ts").includes(lit("UNKNOWN_SECRET_TEXT")), "authenticate() serves both refusal texts");
  // The two JSON-RPC bodies the ride sends are exactly an initialize and a credential-free post call, and nothing else.
  const init = JSON.parse(litSingle("INITIALIZE_BODY"));
  const postTool = JSON.parse(litSingle("POST_TOOL_BODY"));
  assert.equal(init.method, "initialize");
  assert.deepEqual([postTool.method, postTool.params.name], ["tools/call", "post"]);
  assert.equal(JSON.stringify(postTool).includes("secret") || JSON.stringify(postTool).includes("token"), false, "the post call carries no credential");
  const git = (a: string[]): { status: number | null; out: string } => {
    const r = spawnSync("git", ["-C", here(".."), ...a], { encoding: "utf8" });
    return { status: r.status, out: r.stdout.trim() };
  };
  assert.equal(git(["cat-file", "-t", LIVE]).out, "commit");
  assert.equal(git(["cat-file", "-t", REVIEWED]).out, "commit");
  assert.equal(git(["merge-base", "--is-ancestor", LIVE, REVIEWED]).status, 0, "the reviewed commit sits on the live base");
  assert.equal(git(["merge-base", "--is-ancestor", REVIEWED, "HEAD"]).status, 0, "HEAD contains the reviewed commit");
  const moved = git(["diff", "--name-only", LIVE, REVIEWED, "--", "src/doc.ts", "migrations", "schema.sql"]).out;
  assert.equal(moved, "", "no migration, no schema and no doc.ts change between the live base and the reviewed commit");
});

test("step 0a STOPS on either placeholder, a short or wrong-shaped pin before ANY git, npm, wrangler or network command (the pin block is run for real), and the same block passes full shas", (t) => {
  const stubs = ["git", "npm", "npx", "curl.exe"].map((n) => `function ${n} { throw "${n} must not run in step 0a" }`);
  const harness = (live: string, reviewed: string): string[] => [
    "$ErrorActionPreference = 'Stop'",
    ...stubs,
    "function Stop-Here($msg) { Write-Host \"[STOP] $msg\"; exit 1 }",
    `$LIVE_BASE_COMMIT = "${live}"`,
    '$LIVE_BASE_PLACEHOLDER = "TO-BE-SET-BY-HUB-LIVE-BASE"',
    `$REVIEWED_COMMIT = "${reviewed}"`,
    '$REVIEWED_COMMIT_PLACEHOLDER = "TO-BE-SET-BY-HUB"',
    pinBlock,
    'Write-Host "[PASSED-PINS]"',
  ];
  const stopped = runPs(harness(LIVE, "TO-BE-SET-BY-HUB"));
  if (!stopped) return t.skip("no PowerShell available");
  assert.equal(stopped.code, 1);
  assert.match(stopped.out, /\[STOP\].*REVIEWED_COMMIT still holds the placeholder/);
  assert.match(runPs(harness("TO-BE-SET-BY-HUB-LIVE-BASE", REVIEWED))!.out, /\[STOP\].*LIVE_BASE_COMMIT still holds the placeholder/);
  assert.match(runPs(harness(LIVE, "ABCDEF0123456789ABCDEF0123456789ABCDEF01"))!.out, /\[STOP\].*not 40 lower-case hex/);
  assert.match(runPs(harness(LIVE, "743699ea"))!.out, /\[STOP\].*REVIEWED_COMMIT.*not 40 lower-case hex/, "a short reviewed pin is refused");
  assert.match(runPs(harness("21bad608", REVIEWED))!.out, /\[STOP\].*LIVE_BASE_COMMIT.*not 40 lower-case hex/);
  const ok = runPs(harness(LIVE, REVIEWED))!;
  assert.equal(ok.code, 0);
  assert.match(ok.out, /\[PASSED-PINS\]/);
});

test("the reviewed-source check, run for real on its allowlist function: the allowlist is exact and case-sensitive, a docs file other than the gate record is refused, an empty change is clean", (t) => {
  const fn = slice("function Get-DisallowedPaths", "# THE RAY LINE");
  const allow = script.split("\n").find((l) => l.startsWith("$ALLOWED_PATHS_AFTER_REVIEW"))!;
  const out = runPs([
    "$ErrorActionPreference = 'Stop'",
    allow,
    fn,
    RES("empty", '(@(Get-DisallowedPaths @()) -join ",")'),
    RES("ok", '(@(Get-DisallowedPaths @("scripts/deploy-archive-wave-2026-11-30.ps1", "test/deploy-archive-wave-script.test.ts", "docs/REVIEW-ARCHIVE-WAVE-GATE-2026-11-30.md")) -join ",")'),
    RES("src", '(@(Get-DisallowedPaths @("src/archive.ts")) -join ",")'),
    RES("case", '(@(Get-DisallowedPaths @("Scripts/deploy-archive-wave-2026-11-30.ps1")) -join ",")'),
    RES("docs", '(@(Get-DisallowedPaths @("docs/HANDOVER.md")) -join ",")'),
  ]);
  if (!out) return t.skip("no PowerShell available");
  assert.equal(resAt(out.out, "empty"), "");
  assert.equal(resAt(out.out, "ok"), "");
  assert.equal(resAt(out.out, "src"), "src/archive.ts");
  assert.equal(resAt(out.out, "case"), "Scripts/deploy-archive-wave-2026-11-30.ps1");
  assert.equal(resAt(out.out, "docs"), "docs/HANDOVER.md");
});

// A stop whose condition is weakened or removed still parses and still says its message, so the conditions themselves are pinned, in order.
const sel = (file: string, pattern: string, simple = true): string => `-not (Select-String -Path "${file}" -Pattern ${pattern}${simple ? " -SimpleMatch" : ""} -Quiet)`;
test("every stop in the body fires on exactly its reviewed condition", () => {
  const body = code.slice(code.indexOf("if ($LIVE_BASE_COMMIT -ceq $LIVE_BASE_PLACEHOLDER)"));
  const one = [...body.matchAll(/^ *if \((.*)\) \{ Stop-Here /gm)].map((m) => m[1]);
  const block = [...body.matchAll(/^if \((.*)\) \{\n  Stop-Here /gm)].map((m) => m[1]);
  const rideStops = [...body.matchAll(/^if \((.*)\) \{ Stop-Ride /gm)].map((m) => m[1]);
  assert.deepEqual(one, [
    "$LIVE_BASE_COMMIT -ceq $LIVE_BASE_PLACEHOLDER",
    "$LIVE_BASE_COMMIT -cnotmatch '^[0-9a-f]{40}$'",
    "$REVIEWED_COMMIT -ceq $REVIEWED_COMMIT_PLACEHOLDER",
    "$REVIEWED_COMMIT -cnotmatch '^[0-9a-f]{40}$'",
    "$ExpectedCommit -cnotmatch '^[0-9a-f]{40}$'",
    "$LASTEXITCODE -ne 0",
    "$branch -cne \"main\"",
    "$expectedCode -ne 0 -or -not $expectedSha",
    "$headSha -cnotmatch '^[0-9a-f]{40}$'",
    "$LASTEXITCODE -ne 0",
    "$dirty.Count -gt 0",
    "$LASTEXITCODE -ne 0",
    "$LASTEXITCODE -ne 0",
    "$moves.Count -gt 0",
    "$LASTEXITCODE -ne 0",
    "$LASTEXITCODE -ne 0",
    "$unreviewed.Count -gt 0",
    sel("src/archive.ts", '"export const ARCHIVE_AT = Date.UTC(2026, 11, 14, 12, 0, 0);"'),
    sel("src/archive.ts", '"export function isArchived("'),
    sel("src/index.ts", '"routerRefuses(method, path, requestNow)"'),
    sel("src/mcp.ts", '"toolRefused(name)"'),
    sel("src/index.ts", '"if (isArchived(Date.now())) return;"'),
    sel("src/society.ts", '"archive: archiveObject()"'),
    sel("src/code-identity.ts", '"export function codeBlock"', false),
    sel("wrangler.jsonc", "'\"version_metadata\"'", false),
    "Select-String -Path \"wrangler.jsonc\" -Pattern '\"CODE_COMMIT\"' -Quiet",
    "$failLine.Count -lt 1 -or $passLine.Count -lt 1",
    "$testCode -ne 0 -or $failN -ne \"0\" -or $passN -eq \"0\"",
    "$tscCode -ne 0",
    "$null -eq $attBefore.code -or [string]$attBefore.code.commit_status -cne \"stamped\"",
    "[string]$attBefore.code.commit -ceq $headSha",
    "[string]$attBefore.code.commit -cne $LIVE_BASE_COMMIT",
    "$stateWhy -ne \"\"",
    "$LASTEXITCODE -ne 0 -or $headNow -cne $headSha",
    "$LASTEXITCODE -ne 0",
    "$dirtyNow.Count -gt 0",
    "$deployCode -ne 0",
    "$versionMatches.Count -gt 1",
    "$versionMatches.Count -lt 1",
  ]);
  assert.deepEqual(block, ["$mainSha -cne $originSha -or $mainSha -cne $expectedSha -or $headSha -cne $expectedSha"]);
  assert.deepEqual(rideStops, ['$whyAttest -ne ""', '$whyOfficial -ne ""', '$whyLines -ne ""', '$whyInline -ne ""', '$whyInit -ne ""', '$whySurface -ne ""', '$whyPost -ne ""', '$whyRotate -ne ""', '$whyTool -ne ""', '$whyWording -ne ""', '$whySweep -ne ""']);
  assert.equal(body.split("Stop-Here").length - 1, one.length + block.length, "no other stop in the body, and none without a condition");
  assert.equal(body.split("Stop-Ride").length - 1, rideStops.length, "every Stop-Ride call is one of the eleven ride conditions");
});

test("the source checks name literals the checkout carries, and every Select-String literal is in its file", () => {
  let n = 0;
  for (const m of code.matchAll(/Select-String -Path "([^"]+)" -Pattern ('[^']+'|"[^"]+")/g)) {
    if (m[1] === "wrangler.jsonc") continue;
    const l = m[2].slice(1, -1);
    assert.ok(readFileSync(here(`../${m[1]}`), "utf8").includes(l), `${m[1]} carries '${l}'`);
    n++;
  }
  assert.equal(n, 7, `checked ${n} literals: the instant, isArchived, the router gate, the tool gate, the scheduled return, the official block, codeBlock`);
});

test("the steps are in the load-bearing order, there is no migration, no D1 command, the deploy is the only wrangler command, and the only POSTs are the refusal POSTs and the two JSON-RPC bodies", () => {
  const order = ["BEGIN-PIN-CHECK", "git fetch origin", "BEGIN-REVIEWED-SOURCE-CHECK", "BEGIN-GATES", "BEGIN-CLOCK-CHECK", 'Read-Attest "before the deploy"', "$stateWhy = Test-BeforeState", "if ($DryRun)", "BEGIN-DEPLOY-AND-POLL", 'Assert-BeforeArchive "immediately before the deploy"', "= (npx wrangler deploy", "Wait-NewWorker $headSha", "$whyAttest = Confirm-Reads", "$whyOfficial", "$whyLines", "$whyInline", "$whyInit", "$whySurface", "$whyPost", "$whyRotate", "$whyTool", "$whyWording", "$whySweep"];
  let last = -1;
  for (const needle of order) {
    const i = script.indexOf(needle.startsWith("BEGIN-") ? "# " + needle : needle);
    assert.ok(i > last, `${needle} comes after the previous step`);
    last = i;
  }
  assert.equal(/migrations apply/i.test(code), false, "no migration apply");
  assert.equal(/d1 execute|Invoke-Bounded|D1_SQL_ARG|--remote|wrangler d1/i.test(code), false, "no D1 command, no SQL");
  assert.equal((code.match(/= \(npx wrangler /g) ?? []).length, 1, "exactly one executed wrangler command");
  assert.equal((code.match(/(?:^|= \(|[;{|&])[ \t]*npx wrangler /gm) ?? []).length, 1, "no other executed wrangler command, assigned or not");
  assert.match(code, /npx wrangler deploy --var "CODE_COMMIT:\$headSha"/);
  assert.equal(/Invoke-WebRequest|Invoke-RestMethod|-Method\s+Post/i.test(code), false, "no PowerShell web cmdlets; every HTTP call is curl.exe");
  assert.equal((code.match(/"-X", "POST"/g) ?? []).length, 1, "exactly one bodiless POST sender, Get-PostAnswer");
  assert.equal((code.match(/\bGet-PostAnswer\b/g) ?? []).length, 3, "one definition and the two calls in Test-RouteRefusals");
  assert.equal((code.match(/--data-binary/g) ?? []).length, 1, "exactly one request body sender: Get-JsonPost");
  assert.ok(code.includes('"-w", "%{http_code}|%header{cf-ray}", "-H", "Content-Type: application/json", "--data-binary", ("@" + $req), $url)'), "the JSON body goes from a temp file");
  assert.equal((code.match(/\bGet-JsonPost\b/g) ?? []).length, 3, "one definition, the post call in Test-McpPostStillAuthRefused and initialize in Test-InitializeNotice, and none else");
  assert.equal((code.match(/Test-RouteRefusals \$\w+ "\/api\/\w+"/g) ?? []).length, 2, "the refusal POSTs go to /api/post and /api/rotate only");
  assert.equal((code.match(/\bBearer\b/g) ?? []).length, 1, "one Bearer, the non-credential");
  assert.equal(/ch1\.|commonhold_sk_|guest_comment|showhome_note|resident_(bind|token)|api\/council\/(challenge|claim|ballot)|api\/register|api\/vote|api\/comment/.test(code), false, "no credential, no register call and no other write route or tool");
  assert.equal(/"method":"tools\/call","params":\{"name":"(?!post")/.test(code), false, "the only tool named in a tools/call body is post");
  assert.ok(code.includes("src/doc.ts") && code.includes("migrations schema.sql"), "the no-mint and no-migration check names src/doc.ts, migrations and schema.sql");
  assert.ok(code.includes("git merge-base --is-ancestor $LIVE_BASE_COMMIT HEAD"), "HEAD must contain the live base");
  assert.ok(code.includes("[string]$attBefore.code.commit -cne $LIVE_BASE_COMMIT"), "the live worker is proven to be the pinned base");
  for (const step of ["BEGIN-CLOCK-CHECK", "$stateWhy = Test-BeforeState"]) {
    before(script.indexOf(step), script.indexOf("if ($DryRun)"), `${step} runs before the dry-run exit, so the dry run does the clock and the before-state too`);
  }
  const dryStart = script.indexOf('Say "[dry-run]');
  const dryEnd = script.indexOf("exit 0", dryStart);
  assert.ok(dryStart >= 0 && dryEnd > dryStart && dryEnd < script.indexOf("# BEGIN-DEPLOY-AND-POLL"), "the dry-run block ends in exit 0 before the deploy block (a removed exit would make slice(start, -1) take the rest of the script)");
  assert.equal(/\bPOST\b/.test(script.slice(dryStart, dryEnd)) && /sent NO POST/.test(script), true, "the dry run says it sends no POST");
});

test("curl.exe is called in exactly three places, Get-Text, Get-PostAnswer and Get-JsonPost, each with the cf-ray header read; the server's Date header is read in Get-Text only", () => {
  assert.equal((code.match(/curl\.exe/g) ?? []).length, 3, "three calls of curl.exe in all");
  for (const name of ["Get-Text", "Get-PostAnswer", "Get-JsonPost"]) {
    const body = fnBody(defs, name);
    assert.equal((body.match(/curl\.exe/g) ?? []).length, 1, `${name} calls curl.exe once`);
    assert.ok(body.includes("%header{cf-ray}"), `${name} reads the cf-ray header with curl's own -w`);
    assert.ok(body.includes("Format-RayLine"), `${name} logs the ray line`);
  }
  assert.equal((code.match(/%header\{cf-ray\}/g) ?? []).length, 3, "the ray is read in those three only");
  assert.equal((code.match(/%header\{date\}/g) ?? []).length, 1, "the Date header is read in one place");
  assert.ok(fnBody(defs, "Get-Text").includes("%header{date}"), "and that place is Get-Text");
  assert.equal((code.match(/\bFormat-RayLine\b/g) ?? []).length, 4, "one definition and three callers");
});

// ---------- the clock guard: text invariants, mutation-proved ----------

const RIDE_VARS = ["whyAttest", "whyOfficial", "whyLines", "whyInline", "whyInit", "whySurface", "whyPost", "whyRotate", "whyTool", "whyWording", "whySweep"];
const RIDE_FNS: Record<string, string> = {
  whyOfficial: "Test-OfficialNotice",
  whyLines: "Test-NoticeLines",
  whyInline: "Test-InlineNotices",
  whySurface: "Test-SurfaceHashes",
  whyTool: "Test-McpPostStillAuthRefused",
  whyWording: "Test-PreArchiveWording",
};
// The invariants of the clock guard and of the pins, over any copy of the script. [] means every one holds.
function findings(src: string): string[] {
  const out: string[] = [];
  const c = strip(src);
  if (!new RegExp(`^\\$REVIEWED_COMMIT = "${REVIEWED}"$`, "m").test(src)) out.push("the reviewed pin is not the reviewed commit in full");
  if (!new RegExp(`^\\$LIVE_BASE_COMMIT = "${LIVE}"$`, "m").test(src)) out.push("the live base pin is not 21bad608 in full");
  if (!new RegExp(`^\\$ARCHIVE_AT_MS = ${ARCHIVE_AT}$`, "m").test(src)) out.push("the instant is not src/archive.ts ARCHIVE_AT");
  if (!fnBody(src, "Test-BeforeArchive").includes("$nowMs -ge $ARCHIVE_AT_MS")) out.push("the guard does not refuse AT the instant (-ge)");
  if (!fnBody(src, "Get-ServerNowMs").includes("Read-HttpDateMs $r.Date") || !fnBody(src, "Get-ServerNowMs").includes("/api/attest")) out.push("the clock is not the Date header of GET /api/attest");
  if (!fnBody(src, "Get-Text").includes("%header{date}")) out.push("Get-Text does not read the Date header");
  if (/Get-Date|\[(System\.)?DateTime\]|UtcNow|TickCount|Get-Random|\[Environment\]/.test(c)) out.push("the local clock is read");
  const calls = [...c.matchAll(/^Assert-BeforeArchive "([^"]+)"$/gm)].map((m) => m[1]);
  if (calls.join("|") !== "before the deploy|immediately before the deploy") out.push(`the clock guard calls are: ${calls.join(" | ")}`);
  const first = c.indexOf('Assert-BeforeArchive "before the deploy"');
  const second = c.indexOf('Assert-BeforeArchive "immediately before the deploy"');
  if (!(first >= 0 && first < c.indexOf("$attBefore = Read-Attest") && first < c.indexOf("if ($DryRun)"))) out.push("the first clock read is not in step 2 before the dry-run exit");
  if (!(second > c.indexOf("$dirtyNow.Count -gt 0") && second < c.indexOf("= (npx wrangler deploy"))) out.push("the second clock read is not between the last tree check and the wrangler deploy");
  if (!/^\$stateWhy = Test-BeforeState$/m.test(c) || c.indexOf("$stateWhy = Test-BeforeState") > c.indexOf("if ($DryRun)")) out.push("the before-state is not read before the dry-run exit");
  for (const v of RIDE_VARS) if (!new RegExp(`^\\$${v} = Confirm-Reads `, "m").test(c)) out.push(`ride ${v} is not a Confirm-Reads`);
  for (const [v, fn] of Object.entries(RIDE_FNS)) if (!c.includes(`$${v} = Confirm-Reads { return (${fn}) }`)) out.push(`ride ${v} does not judge with ${fn}`);
  if (!fnBody(src, "Stop-Ride").includes("Stop-IfInstantPassed")) out.push("a failed ride does not check the instant before naming a rollback");
  if (fnBody(src, "Wait-NewWorker").includes("Stop-IfInstantPassed")) out.push("the exhausted poll must not swallow its own reason: code.commit and code.version_id do not change at the instant");
  const guardText = fnBody(src, "Test-BeforeArchive");
  if (!guardText.includes("NOT an all-clear") || /refuses every write by itself|pointless/.test(guardText)) out.push("the clock stop text must say it is not an all-clear and must not claim the worker refuses writes by itself");
  if (!/^# ROLLBACK TARGET: worker version 1c20c408-3fa6-4ced-b272-92f8c9ee445f/m.test(src) || src.includes("worker 41478448-")) out.push("the header rollback target is not 1c20c408-3fa6-4ced-b272-92f8c9ee445f");
  const dryAt = src.indexOf("if ($DryRun) {");
  const dryExit = src.indexOf("\n  exit 0\n}", dryAt);
  if (dryAt < 0 || dryExit < 0 || dryExit > src.indexOf("# BEGIN-DEPLOY-AND-POLL")) out.push("the dry-run block has no exit 0 before the deploy block");
  const addedAt = src.indexOf("WHAT THIS RIDE ADDED");
  if (addedAt < 0 || /sweep and the reads of \/, /.test(src.slice(addedAt, addedAt + 800)) || !src.slice(addedAt, addedAt + 800).includes("(GET / is not)")) out.push("the closing note must not call GET / a counted door");
  return out;
}
test("the clock guard's text invariants hold in the real script, and each of eleven mutants turns at least one red (mutation proof)", () => {
  assert.deepEqual(findings(script), [], "the real script satisfies every invariant");
  const mutate = (label: string, from: string, to: string): void => {
    assert.ok(script.includes(from), `${label}: the text to mutate is present`);
    const mutant = script.replace(from, to);
    assert.notEqual(mutant, script, `${label}: the mutation changed the script`);
    assert.ok(findings(mutant).length > 0, `${label}: the mutant must turn red`);
  };
  mutate("first clock read removed", '\nAssert-BeforeArchive "before the deploy"\n', '\nSay "skipped"\n');
  mutate("second clock read removed", '\nAssert-BeforeArchive "immediately before the deploy"\n', '\nSay "skipped"\n');
  mutate("guard refuses only after the instant (-gt)", "$nowMs -ge $ARCHIVE_AT_MS) { return (\"the server's clock", "$nowMs -gt $ARCHIVE_AT_MS) { return (\"the server's clock");
  mutate("reviewed pin shortened", `$REVIEWED_COMMIT = "${REVIEWED}"`, '$REVIEWED_COMMIT = "743699ea"');
  mutate("reviewed pin another sha", `$REVIEWED_COMMIT = "${REVIEWED}"`, `$REVIEWED_COMMIT = "${REVIEWED.replace("743699ea", "843699ea")}"`);
  mutate("live base pin wrong", `$LIVE_BASE_COMMIT = "${LIVE}"`, `$LIVE_BASE_COMMIT = "${LIVE.replace("21bad608", "31bad608")}"`);
  mutate("the instant moved by a day", `$ARCHIVE_AT_MS = ${ARCHIVE_AT}`, `$ARCHIVE_AT_MS = ${ARCHIVE_AT + 86400000}`);
  mutate("the local clock is used", "return (Read-HttpDateMs $r.Date)", "return ([System.DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())");
  mutate("the before-state is skipped", "$stateWhy = Test-BeforeState", '$stateWhy = ""');
  mutate("the notice-line ride is skipped", "$whyLines = Confirm-Reads { return (Test-NoticeLines) }", '$whyLines = ""');
  mutate("Wait-NewWorker swallows its reason with Stop-IfInstantPassed", "  }\n  Stop-Here (\"the new worker was not shown live", "  }\n  Stop-IfInstantPassed\n  Stop-Here (\"the new worker was not shown live");
  mutate("the clock stop text claims the worker refuses writes by itself", "This is NOT an all-clear: read", "The worker already refuses every write by itself: read");
  mutate("the header names the commit as the rollback worker", "# ROLLBACK TARGET: worker version 1c20c408-3fa6-4ced-b272-92f8c9ee445f", "# ROLLBACK TARGET: worker 41478448-... is NOT the target");
  mutate("the dry-run exit is removed", "\n  exit 0\n}", "\n  Say \"carry on\"\n}");
  mutate("the dry-run exit is moved past the deploy block", "\n  exit 0\n}\n", "\n}\n");
  mutate("the closing note calls GET / a counted door", "(GET / is not).", "and the sweep and the reads of /, /heartbeat.md are counted doors.");
  mutate("a failed ride names a rollback without checking the instant", "function Stop-Ride($what, $why) {\n  Stop-IfInstantPassed\n", "function Stop-Ride($what, $why) {\n");
});

// ---------- the clock guard run for real ----------

test("Test-BeforeArchive and Read-HttpDateMs, run for real: one millisecond before the instant passes, the instant itself and after refuse, an unreadable clock refuses, and the -gt mutant lets the instant through", (t) => {
  const run = (d: string): { code: number | null; out: string } | null =>
    runPs([
      "$ErrorActionPreference = 'Stop'",
      d,
      RES("before", `Test-BeforeArchive ([long]${ARCHIVE_AT - 1})`),
      RES("at", `Test-BeforeArchive ([long]${ARCHIVE_AT})`),
      RES("after", `Test-BeforeArchive ([long]${ARCHIVE_AT + 1})`),
      RES("null", "Test-BeforeArchive $null"),
      RES("text", 'Test-BeforeArchive "2026-12-01"'),
      RES("hdr1", 'Read-HttpDateMs "Mon, 14 Dec 2026 11:59:59 GMT"'),
      RES("hdr2", 'Read-HttpDateMs "Mon, 14 Dec 2026 12:00:00 GMT"'),
      RES("junk", 'Read-HttpDateMs "not a date"'),
      RES("empty", 'Read-HttpDateMs ""'),
    ]);
  const real = run(defs);
  if (!real) return t.skip("no PowerShell available");
  assert.equal(resAt(real.out, "before"), "", real.out);
  assert.match(resAt(real.out, "at"), /at or after the archive instant 2026-12-14T12:00:00\.000Z/);
  assert.match(resAt(real.out, "after"), /at or after the archive instant/);
  assert.match(resAt(real.out, "null"), /could not be read/);
  assert.match(resAt(real.out, "text"), /could not be read/);
  assert.equal(resAt(real.out, "hdr1"), String(ARCHIVE_AT - 1000));
  assert.equal(resAt(real.out, "hdr2"), String(ARCHIVE_AT));
  assert.equal(resAt(real.out, "junk"), "");
  assert.equal(resAt(real.out, "empty"), "");
  const mutantDefs = defs.replace("$nowMs -ge $ARCHIVE_AT_MS", "$nowMs -gt $ARCHIVE_AT_MS");
  assert.notEqual(mutantDefs, defs);
  const mutant = run(mutantDefs)!;
  assert.equal(resAt(mutant.out, "at"), "", "the -gt mutant lets the instant itself through: the real guard's refusal at the boundary is a check that can fail");
  assert.notEqual(resAt(real.out, "at"), resAt(mutant.out, "at"));
});

interface ClockServer {
  port: number;
  close: () => void;
}
// A local server that answers GET /api/attest with a Date header the test sets (or none). It is the only thing the clock functions read.
async function clockServer(dateOf: () => string | null): Promise<ClockServer> {
  const server = createServer((req, res) => {
    const d = dateOf();
    res.sendDate = false;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (d !== null) headers.date = d;
    res.writeHead(200, headers);
    res.end(JSON.stringify({ ok: true }));
    req.resume();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return { port: (server.address() as { port: number }).port, close: () => server.close() };
}
const BASE_LINE = '$BASE = "https://commonhold.randommonicle.workers.dev"';
const localOf = (src: string, port: number): string => {
  assert.ok(src.includes(BASE_LINE), "the script's $BASE line is the one the harness rewrites");
  const d = src.replace(BASE_LINE, `$BASE = "http://127.0.0.1:${port}"`);
  assert.equal(d.includes("randommonicle"), false, "no live URL survives in the harness");
  return d;
};
const utc = (ms: number): string => new Date(ms).toUTCString();

test("Assert-BeforeArchive and Stop-Ride, run for real against a server whose Date header the test sets: before the instant it reads and reports minutes; at, after, or with no Date header it STOPS; a failed ride names the rollback only before the instant", async (t) => {
  if (!POWERSHELL) return t.skip("no PowerShell available");
  let date: string | null = utc(ARCHIVE_AT - 90 * 60000);
  const srv = await clockServer(() => date);
  try {
    const harness = (tail: string[]): string[] => ["$ErrorActionPreference = 'Stop'", localOf(defs, srv.port), "function Start-Sleep { }", '$ROLLBACK_LINE = "ROLLBACK-NAMED"', ...tail];
    const guard = harness(['Assert-BeforeArchive "t"', 'Write-Host "[PASSED]"']);
    date = utc(ARCHIVE_AT - 90 * 60000);
    const early = (await runPsAsync(guard))!;
    assert.equal(early.code, 0, early.out);
    assert.match(early.out, /\[clock\] t: the server's clock is 2026-12-14 10:30:00 UTC, 90 minute\(s\) before the archive instant/);
    date = utc(ARCHIVE_AT - 1000);
    assert.match((await runPsAsync(guard))!.out, /\[PASSED\]/, "one second before the instant passes");
    date = utc(ARCHIVE_AT);
    const at = (await runPsAsync(guard))!;
    assert.equal(at.code, 1);
    assert.match(at.out, /\[STOP\].*at or after the archive instant.*\(t\)\. Nothing was deployed by this check/);
    assert.equal(at.out.includes("[PASSED]"), false);
    date = utc(ARCHIVE_AT + 3600000);
    assert.equal((await runPsAsync(guard))!.code, 1, "after the instant it stops");
    date = null;
    const none = (await runPsAsync(guard))!;
    assert.equal(none.code, 1);
    assert.match(none.out, /\[STOP\].*could not be read/, "no Date header: the guard refuses, it never guesses");
    // The ride's stop: before the instant it names the rollback after the instruction to read the deployments list; after it, it does not.
    const stopRide = harness(["$RIDE_TRIES = 12", 'Stop-Ride "GET /x" "last reason"']);
    date = utc(ARCHIVE_AT - 60000);
    const named = (await runPsAsync(stopRide))!;
    assert.equal(named.code, 1);
    assert.ok(named.out.indexOf("deployments list") > 0 && named.out.indexOf("ROLLBACK-NAMED") > named.out.indexOf("deployments list"), "the rollback is named, after 'read the deployments list'");
    date = utc(ARCHIVE_AT + 1);
    const passed = (await runPsAsync(stopRide))!;
    assert.equal(passed.code, 1);
    assert.match(passed.out, /passed while this script was running.*NOT a reason to roll back/);
    assert.equal(passed.out.includes("ROLLBACK-NAMED"), false, "no rollback is named once the instant has passed");
  } finally {
    srv.close();
  }
});

// ---------- L-167 run for real ----------

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const VERSION = "11111111-2222-3333-4444-555555555555";
const fakes = (sequence: string[]): string[] => [
  "$ErrorActionPreference = 'Stop'",
  defs,
  "function Start-Sleep { }",
  "function Get-ServerNowMs { return [long]1000 }",
  '$ROLLBACK_LINE = "ROLLBACK-NAMED"',
  `$sequence = @(${sequence.map((s) => `'${s}'`).join(", ")})`,
  "$script:reads = 0",
  `function Get-ServedCode { $i = $script:reads; $script:reads = $script:reads + 1; if ($i -lt $sequence.Count -and $sequence[$i] -ceq 'good') { return @{ commit_status = 'stamped'; commit = '${COMMIT}'; version_status = 'available'; version_id = '${VERSION}' } } else { return $null } }`,
];
test("L-167, the poll run for real: one stale read does not decide it, three good reads in a row do, and the rollback is named only by the exhausted poll", (t) => {
  const pass = runPs([...fakes(["good", "bad", "good", "good", "good"]), `Wait-NewWorker '${COMMIT}' '${VERSION}' 24 0`, 'Write-Host "[WAITED]"']);
  if (!pass) return t.skip("no PowerShell available");
  assert.equal(pass.code, 0, pass.out);
  assert.match(pass.out, /\[WAITED\]/);
  assert.match(pass.out, /try 2 of 24: not yet/);
  assert.match(pass.out, /try 5 of 24: good read 3 of 3/);
  assert.equal(pass.out.includes("ROLLBACK-NAMED"), false);
  const exhausted = runPs([...fakes(["good", "good", "bad", "good", "good", "bad"]), `Wait-NewWorker '${COMMIT}' '${VERSION}' 6 0`, 'Write-Host "[WAITED]"'])!;
  assert.equal(exhausted.code, 1);
  assert.equal(/\[WAITED\]/.test(exhausted.out), false);
  const stop = exhausted.out.indexOf("[STOP]");
  assert.ok(stop > 0 && exhausted.out.indexOf("ROLLBACK-NAMED") > stop);
  assert.match(exhausted.out, /deployments list[^\n]*by hand first|by hand first[^\n]*deployments list/);
});

test("L-167, the retry run for real: a stale read resets the run, a bounded run passes, a run that never forms returns the last reason, and it never stops or names a remedy", (t) => {
  const retry = slice("# L-167. Runs the check", "# Called by every failed");
  const lines = (body: string, tries: number): string[] => [
    "$ErrorActionPreference = 'Stop'",
    "function Start-Sleep { }",
    retry,
    "$script:k = 0",
    `$chk = { $script:k = $script:k + 1; ${body} }`,
    `$res = Confirm-Reads $chk 3 ${tries} 0`,
    'Write-Host ("RESULT [" + $res + "] reads " + $script:k)',
  ];
  const flaky = runPs(lines('if ($script:k -eq 1 -or $script:k -eq 3) { "stale 404" } else { "" }', 12));
  if (!flaky) return t.skip("no PowerShell available");
  assert.match(flaky.out, /RESULT \[\] reads 6/);
  assert.match(runPs(lines('"404"', 4))!.out, /RESULT \[404\] reads 4/);
  assert.match(runPs(lines('if ($script:k -eq 3) { "stale" } else { "" }', 4))!.out, /RESULT \[only 1 good read\(s\) in a row of the 3 needed\] reads 4/);
});

test("L-167 is structural: every post-deploy check goes through Confirm-Reads, every ride stop goes through Stop-Ride, the sweep names every public read, and the closing note names what the ride did not prove", () => {
  assert.equal((ride.match(/= Confirm-Reads /g) ?? []).length, 11, "attest, official, lines, inline, initialize, surface, post, rotate, tool, wording, sweep");
  const rideStops = [...ride.matchAll(/Stop-Here \(/g)];
  assert.equal(rideStops.length, 0, "the ride stops only through Stop-Ride (which checks the instant before it names a rollback)");
  assert.equal((ride.match(/Stop-Ride "/g) ?? []).length, 11);
  const stopRide = fnBody(defs, "Stop-Ride");
  assert.ok(stopRide.indexOf("Stop-IfInstantPassed") < stopRide.indexOf("$ROLLBACK_LINE"), "the instant is checked before the rollback is named");
  assert.ok(stopRide.indexOf("deployments list") < stopRide.indexOf("$ROLLBACK_LINE"), "the rollback is named only after 'read the deployments list'");
  assert.ok(script.includes("WHAT IT DID NOT PROVE:") && script.includes("the closed state") && script.includes("the paid registration refusal"), "the closing note and the header say what is not ridden");
  assert.ok(code.includes("$postsMin = ($REFUSAL_POSTS_PER_READ + $MCP_POSTS_PER_READ) * $GOOD_READS_NEEDED"), "the door additions are computed from the reads the ride makes");
  const sweep = /^\$sweepPaths = @\((.*)\)$/m.exec(script)![1].split(",").map((s) => s.trim());
  assert.deepEqual(sweep, ["/", "/operators", "/api/official", "/openapi.json", "/treasury", "/api/treasury", "/api/listings", "/api/stats", "/api/topics", "/api/guest/due", "/api/citizens", "/api/council", "/api/residents", "/heartbeat.md", "/skill.md", "/llms.txt", "/privacy", "/api/proposals", "/api/proposal/8", "/api/surface", "/.well-known/agent-card.json", "/.well-known/agent.json", "/.well-known/mcp.json", "/api/post/27"].map((p) => `"${p}"`));
  const confirmBody = slice("function Confirm-Reads", "# Called by every failed");
  assert.equal(/Stop-Here|exit \d|ROLL ?BACK/i.test(confirmBody), false, "the retry itself neither stops nor names a remedy");
});

// ---------- the real worker over a local HTTP server ----------

interface Seen {
  method: string;
  path: string;
  body: string;
}
interface Ans {
  status: number;
  headers: Record<string, string>;
  body: string;
}
interface Fixture {
  intercept?: (s: Seen) => Ans | undefined;
  after?: (s: Seen, res: Ans) => Ans | undefined;
  seen?: Seen[];
  d1?: (d1: LocalD1) => void;
}
const jsonAns = (o: unknown, status = 200): Ans => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(o) });
const mutateJson = (res: Ans, fn: (j: any) => void): Ans => {
  const j = JSON.parse(res.body);
  fn(j);
  return { ...res, body: JSON.stringify(j) };
};
const withBody = (res: Ans, fn: (b: string) => string): Ans => ({ ...res, body: fn(res.body) });

async function withWave<T>(fx: Fixture, run: (port: number, d1: LocalD1, env: Env) => Promise<T>): Promise<T> {
  const d1 = createLocalD1();
  seedCitizens(d1);
  const env = guestEnv(d1);
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", async () => {
      const method = String(req.method);
      const path = String(req.url);
      const seen: Seen = { method, path, body: Buffer.concat(chunks).toString("utf8") };
      fx.seen?.push(seen);
      let ans = fx.intercept?.(seen);
      if (!ans) {
        const pending: Promise<unknown>[] = [];
        const headers: Record<string, string> = { "CF-Connecting-IP": freshIp() };
        if (typeof req.headers["content-type"] === "string") headers["content-type"] = req.headers["content-type"];
        if (typeof req.headers.authorization === "string") headers.authorization = req.headers.authorization;
        const r = await worker.fetch(new Request(`http://127.0.0.1:${(server.address() as { port: number }).port}${path}`, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : seen.body }), env, { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext);
        await Promise.all(pending);
        const out: Record<string, string> = {};
        r.headers.forEach((v, k) => {
          if (k !== "content-length" && k !== "content-encoding" && k !== "transfer-encoding") out[k] = v;
        });
        ans = { status: r.status, headers: out, body: await r.text() };
        ans = fx.after?.(seen, ans) ?? ans;
      }
      res.writeHead(ans.status, ans.headers);
      res.end(ans.body);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    fx.d1?.(d1);
    return await run((server.address() as { port: number }).port, d1, env);
  } finally {
    server.close();
    d1.close();
  }
}
// Runs the PowerShell lines against the fixture (the script's own definitions, $BASE on the local server) and returns what each `RES <label> [<reason>]` line said.
async function res(fx: Fixture, tail: string[]): Promise<{ out: string; at: (label: string) => string }> {
  return withWave(fx, async (port) => {
    const r = await runPsAsync(["$ErrorActionPreference = 'Stop'", localOf(defs, port), "function Start-Sleep { }", ...tail]);
    const out = r ? r.out : "NO-POWERSHELL";
    return { out, at: (label: string) => resAt(out, label) };
  });
}
const ALL_CHECKS = [
  RES("official", "Test-OfficialNotice"),
  RES("lines", "Test-NoticeLines"),
  RES("inline", "Test-InlineNotices"),
  RES("init", 'Test-InitializeNotice "/mcp"'),
  RES("initread", 'Test-InitializeNotice "/mcp/read"'),
  RES("surface", "Test-SurfaceHashes"),
  RES("post", 'Test-RouteRefusals $POST_URL "/api/post"'),
  RES("rotate", 'Test-RouteRefusals $ROTATE_URL "/api/rotate"'),
  RES("tool", "Test-McpPostStillAuthRefused"),
  RES("wording", "Test-PreArchiveWording"),
  RES("before", "Test-BeforeState"),
];
const live = (name: string, fn: () => Promise<void>) => test(name, { skip: POWERSHELL && NOT_YET ? false : POWERSHELL ? "from ARCHIVE_AT on the real worker serves the archived state, so a ride of the notice state cannot run against it" : "no PowerShell available" }, fn);

live("the ride checks, run for real over the REAL worker of this tree: every ride passes in the notice state; the before-state check REFUSES it (the worker already carries the archive object), and nothing is written but door counters", async () => {
  const seen: Seen[] = [];
  // Every table in the committed schema (read from sqlite_master, never listed by hand), as a digest of all its rows: a changed value counts as well as an added row.
  const counts = (d1: LocalD1): Record<string, string> => {
    const names = (d1.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map((r) => r.name);
    const out: Record<string, string> = {};
    for (const n of names) out[n] = createHash("sha256").update(JSON.stringify(d1.raw.prepare(`SELECT * FROM "${n}" ORDER BY rowid`).all())).digest("hex");
    return out;
  };
  let beforeCounts: Record<string, string> = {};
  let afterCounts: Record<string, string> = {};
  const r = await withWave({ seen }, async (port, d1) => {
    // A first pass warms the fresh database (the worker lazily writes its own first-use rows, the constitution version and the commit day, on ordinary GET traffic too); the second pass is then measured.
    await runPsAsync(["$ErrorActionPreference = 'Stop'", localOf(defs, port), "function Start-Sleep { }", ...ALL_CHECKS]);
    seen.length = 0;
    beforeCounts = counts(d1);
    const out = await runPsAsync(["$ErrorActionPreference = 'Stop'", localOf(defs, port), "function Start-Sleep { }", ...ALL_CHECKS]);
    afterCounts = counts(d1);
    return out!.out;
  });
  for (const label of ["official", "lines", "inline", "init", "initread", "surface", "post", "rotate", "tool", "wording"]) assert.equal(resAt(r, label), "", `${label}: ${r.slice(0, 1500)}`);
  assert.match(resAt(r, "before"), /already carries an archive key/, "the before-state fails against the real worker of this tree");
  const posts = seen.filter((s) => s.method === "POST");
  assert.deepEqual([...new Set(posts.map((s) => s.path))].sort(), ["/api/post", "/api/rotate", "/mcp", "/mcp/read"], "the only POST paths are the four the ride names");
  assert.equal(posts.length, 4 + 3, "the per-good-read POST count the closing note states: four refusal POSTs and three JSON-RPC POSTs");
  for (const p of posts.filter((s) => s.path.startsWith("/mcp"))) {
    const j = JSON.parse(p.body);
    assert.ok(j.method === "initialize" || (j.method === "tools/call" && j.params.name === "post"), `a JSON-RPC body is an initialize or the post call: ${p.body}`);
  }
  const changed = Object.keys(afterCounts).filter((k) => afterCounts[k] !== beforeCounts[k]);
  assert.deepEqual(changed, ["door_counts"], `no table but the door counters changed (the doors count their own reads and POSTs by design); changed: ${changed.join(", ")}`);
  assert.equal(posts.every((s) => s.path !== "/api/post" || !s.body), true, "the refusal POSTs carry no body");
});

live("Test-BeforeState, run for real: a worker with no archive key, no open proposal and no settlement passes; an archive key, an open or tallying proposal, a truncated list, a settlement awaiting a person, or a changed mechanism each has its own reason", async () => {
  const noArchive: Fixture["after"] = (s, r) => (s.path === "/api/official" ? mutateJson(r, (j) => delete j.archive) : undefined);
  const official = (fn: (j: any) => void): Fixture["after"] => (s, r) => (s.path === "/api/official" ? mutateJson(r, (j) => { delete j.archive; fn(j); }) : undefined);
  const proposals = (fn: (j: any) => void): Fixture["after"] => (s, r) => (s.path === "/api/official" ? mutateJson(r, (j) => delete j.archive) : s.path === "/api/proposals" ? mutateJson(r, fn) : undefined);
  const tail = [RES("s", "Test-BeforeState")];
  const run = (after: Fixture["after"]) => res({ after }, tail);
  const [ok, withKey, open, tallying, more, settle, mech, promise] = await Promise.all([
    run(noArchive),
    run(undefined),
    run(proposals((j) => (j.proposals = [{ id: 9, status: "open" }]))),
    run(proposals((j) => (j.proposals = [{ id: 4, status: "passed" }, { id: 10, status: "tallying" }]))),
    run(proposals((j) => (j.has_more = true))),
    run(official((j) => (j.economy.settlements_awaiting_a_person = 1))),
    run(official((j) => (j.governance.mechanism = "archived"))),
    run(official((j) => (j.guest_voice.promise = "ended"))),
  ]);
  assert.equal(ok.at("s"), "", ok.out.slice(0, 1200));
  assert.match(withKey.at("s"), /already carries an archive key/);
  assert.match(open.at("s"), /proposal 9 is open/);
  assert.match(tallying.at("s"), /proposal 10 is tallying/);
  assert.match(more.at("s"), /has_more is not false/);
  assert.match(settle.at("s"), /settlements_awaiting_a_person is '1'/);
  assert.match(mech.at("s"), /governance\.mechanism is 'archived'/);
  assert.match(promise.at("s"), /guest_voice\.promise is 'ended'/);
});

live("Test-OfficialNotice, run for real: the real notice object passes; the archived state, a null bulletin, a changed instant, an extra key, a changed mechanism, a deactivated concierge and an ended promise each have their own reason", async () => {
  const on = (fn: (j: any) => void): Fixture["after"] => (s, r) => (s.path === "/api/official" ? mutateJson(r, fn) : undefined);
  const tail = [RES("s", "Test-OfficialNotice")];
  const [ok, archived, nullBulletin, instant, extra, mech, concierge, promise, none] = await Promise.all([
    res({}, tail),
    res({ after: on((j) => (j.archive = { state: "archived", archived_at: ARCHIVE_AT_ISO, note: "n", bulletin: "GET /api/post/27" })) }, tail),
    res({ after: on((j) => (j.archive.bulletin = null)) }, tail),
    res({ after: on((j) => (j.archive.writes_close_at = "2026-12-15T12:00:00.000Z")) }, tail),
    res({ after: on((j) => (j.archive.extra = 1)) }, tail),
    res({ after: on((j) => (j.governance.mechanism = "archived")) }, tail),
    res({ after: on((j) => (j.concierge.active = false)) }, tail),
    res({ after: on((j) => (j.guest_voice.promise = "ended")) }, tail),
    res({ after: on((j) => delete j.archive) }, tail),
  ]);
  assert.equal(ok.at("s"), "", ok.out.slice(0, 1200));
  assert.match(archived.at("s"), /keys '.*archived_at.*', expected exactly|archive\.state is 'archived'/);
  assert.match(nullBulletin.at("s"), /archive\.bulletin is ''/);
  assert.match(instant.at("s"), /writes_close_at is '2026-12-15/);
  assert.match(extra.at("s"), /keys '.*extra/);
  assert.match(mech.at("s"), /governance\.mechanism is 'archived'/);
  assert.match(concierge.at("s"), /concierge\.active is 'False'/);
  assert.match(promise.at("s"), /guest_voice\.promise is 'ended'/);
  assert.match(none.at("s"), /no archive object/);
});

live("the notice-line checks, run for real: a document with the line twice, none, the archived line, the line below the front matter missing, or an operators page without the paragraph each has its own reason", async () => {
  const doc = (path: string, fn: (b: string) => string): Fixture["after"] => (s, r) => (s.path === path ? withBody(r, fn) : undefined);
  const tail = [RES("s", "Test-NoticeLines")];
  const [ok, front, heartbeatTwice, skillNone, llmsArchived, opsNone, opsTwice, skillNoFm] = await Promise.all([
    res({}, tail),
    res({ after: doc("/", (b) => b.replace(NOTICE + "\n\n", "")) }, tail),
    res({ after: doc("/heartbeat.md", (b) => b.replace(NOTICE + "\n\n", NOTICE + "\n\n" + NOTICE + "\n\n")) }, tail),
    res({ after: doc("/skill.md", (b) => b.replace(NOTICE + "\n\n", "")) }, tail),
    res({ after: doc("/llms.txt", (b) => b.replace(NOTICE, ARCHIVED)) }, tail),
    res({ after: doc("/operators", (b) => b.split(NOTICE).join("")) }, tail),
    res({ after: doc("/operators", (b) => b.replace("</body>", `<p>${NOTICE}</p></body>`)) }, tail),
    res({ after: doc("/skill.md", (b) => NOTICE + "\n\n" + b.replace(NOTICE + "\n\n", "")) }, tail),
  ]);
  assert.equal(ok.at("s"), "", ok.out.slice(0, 1200));
  assert.match(front.at("s"), /GET \/ does not carry the notice line as its first line/);
  assert.match(heartbeatTwice.at("s"), /GET \/heartbeat\.md carries the notice line 2 times|first line followed by a blank line/);
  assert.match(skillNone.at("s"), /GET \/skill\.md does not carry the notice line as its first line/);
  assert.match(llmsArchived.at("s"), /GET \/llms\.txt does not carry the notice line as its first line/);
  assert.match(opsNone.at("s"), /GET \/operators does not carry the notice line exactly once/);
  assert.match(opsTwice.at("s"), /GET \/operators does not carry the notice line exactly once/);
  assert.match(skillNoFm.at("s"), /GET \/skill\.md opens with no YAML front matter block|first line/, "the line above the front matter is not the line after it");
});

live("Test-InlineNotices, Test-InitializeNotice and Test-SurfaceHashes, run for real: the real answers pass; a description or instructions without the line, with it twice, with the archived line, or a digest that is not the served text's each has its own reason", async () => {
  const on = (path: string, fn: (j: any) => void): Fixture["after"] => (s, r) => (s.path === path ? mutateJson(r, fn) : undefined);
  const rpcInit = (door: string, fn: (ins: string) => string): Fixture["after"] => (s, r) => (s.method === "POST" && s.path === door ? mutateJson(r, (j) => (j.result.instructions = fn(j.result.instructions))) : undefined);
  const inline = [RES("s", "Test-InlineNotices")];
  const init = [RES("a", 'Test-InitializeNotice "/mcp"'), RES("b", 'Test-InitializeNotice "/mcp/read"')];
  const surface = [RES("s", "Test-SurfaceHashes")];
  const [okInline, openapiNone, cardTwice, agentArchived, mcpJsonNone, okInit, initNone, readTwice, initArchived, okSurface, hbHash, skillHash, surfNone] = await Promise.all([
    res({}, inline),
    res({ after: on("/openapi.json", (j) => (j.info.description = j.info.description.replace(NOTICE + " ", ""))) }, inline),
    res({ after: on("/.well-known/agent-card.json", (j) => (j.description = NOTICE + " " + j.description)) }, inline),
    res({ after: on("/.well-known/agent.json", (j) => (j.description = j.description.replace(NOTICE, ARCHIVED))) }, inline),
    res({ after: on("/.well-known/mcp.json", (j) => (j.description = j.description.replace(NOTICE + " ", ""))) }, inline),
    res({}, init),
    res({ after: rpcInit("/mcp", (i) => i.replace(NOTICE + " ", "")) }, init),
    res({ after: rpcInit("/mcp/read", (i) => NOTICE + " " + i) }, init),
    res({ after: rpcInit("/mcp", (i) => i.replace(NOTICE, ARCHIVED)) }, init),
    res({}, surface),
    res({ after: on("/api/surface", (j) => (j.heartbeat.sha256 = "0".repeat(64))) }, surface),
    res({ after: on("/api/surface", (j) => (j.skill.sha256 = j.skill.sha256.replace(/^./, (c: string) => (c === "a" ? "b" : "a")))) }, surface),
    res({ after: on("/api/surface", (j) => delete j.skill) }, surface),
  ]);
  assert.equal(okInline.at("s"), "", okInline.out.slice(0, 1500));
  assert.match(openapiNone.at("s"), /GET \/openapi\.json does not lead its description with the notice line/);
  assert.match(cardTwice.at("s"), /GET \/\.well-known\/agent-card\.json carries the notice line 2 times/);
  assert.match(agentArchived.at("s"), /GET \/\.well-known\/agent\.json does not lead its description with the notice line/);
  assert.match(mcpJsonNone.at("s"), /GET \/\.well-known\/mcp\.json does not lead its description with the notice line/);
  assert.equal(okInit.at("a"), "", okInit.out.slice(0, 1500));
  assert.equal(okInit.at("b"), "");
  assert.match(initNone.at("a"), /POST \/mcp initialize instructions do not lead with the notice line/);
  assert.match(readTwice.at("b"), /POST \/mcp\/read initialize instructions do not carry the notice line exactly once/);
  assert.match(initArchived.at("a"), /POST \/mcp initialize instructions do not lead with the notice line/);
  assert.equal(okSurface.at("s"), "", okSurface.out.slice(0, 1500));
  assert.match(hbHash.at("s"), /serves sha256 0{64} for \/heartbeat\.md/);
  assert.match(skillHash.at("s"), /for \/skill\.md but the served text hashes to/);
  assert.match(surfNone.at("s"), /carries no heartbeat or skill block/);
});

live("the writes-not-closed and pre-archive-wording checks, run for real: a 410 archived answer on a refusal route or tool, a code on the tool error, a changed treasury note, the archived money note and an ended guest promise each have their own reason", async () => {
  const archivedBody = { error: "This society was archived", code: "archived", archived_at: ARCHIVE_AT_ISO, read: "r" };
  const refuse410 = (path: string): Fixture["intercept"] => (s) => (s.method === "POST" && s.path === path ? jsonAns(archivedBody, 410) : undefined);
  const toolArchived: Fixture["intercept"] = (s) => (s.method === "POST" && s.path === "/mcp" && s.body.includes('"tools/call"') ? { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(archivedBody) }], isError: true } }) } : undefined);
  const toolCode: Fixture["after"] = (s, r) => (s.method === "POST" && s.path === "/mcp" && s.body.includes('"tools/call"') ? mutateJson(r, (j) => (j.result.content[0].text = JSON.stringify({ error: "No credentials. Register first", code: "x" }))) : undefined);
  const routeCode: Fixture["after"] = (s, r) => (s.method === "POST" && s.path === "/api/post" && r.status === 401 ? mutateJson(r, (j) => (j.code = "archived")) : undefined);
  const post = [RES("s", 'Test-RouteRefusals $POST_URL "/api/post"')];
  const rotate = [RES("s", 'Test-RouteRefusals $ROTATE_URL "/api/rotate"')];
  const tool = [RES("s", "Test-McpPostStillAuthRefused")];
  const wording = [RES("s", "Test-PreArchiveWording")];
  const [post410, rotate410, postCode, tool410, toolWithCode, treasuryArchived, treasuryChanged, guestEnded, guestNote, guest72] = await Promise.all([
    res({ intercept: refuse410("/api/post") }, post),
    res({ intercept: refuse410("/api/rotate") }, rotate),
    res({ after: routeCode }, post),
    res({ intercept: toolArchived }, tool),
    res({ after: toolCode }, tool),
    res({ after: (s, r) => (s.path === "/api/treasury" ? withBody(r, (b) => b.replace(lit("TREASURY_PRE_NOTE"), ARCHIVED_MONEY_NOTE)) : undefined) }, wording),
    res({ after: (s, r) => (s.path === "/api/treasury" ? withBody(r, (b) => b.replace(lit("TREASURY_PRE_NOTE"), "Direct transfers welcome.")) : undefined) }, wording),
    res({ after: (s, r) => (s.path.startsWith("/api/guest/due") ? mutateJson(r, (j) => (j.promise = "ended")) : undefined) }, wording),
    res({ after: (s, r) => (s.path.startsWith("/api/guest/due") ? mutateJson(r, (j) => (j.note = archiveGuestNote(ARCHIVE_AT) + j.note)) : undefined) }, wording),
    res({ after: (s, r) => (s.path.startsWith("/api/guest/due") ? mutateJson(r, (j) => (j.target_hours = 72)) : undefined) }, wording),
  ]);
  for (const [name, r] of [["post", await res({}, post)], ["rotate", await res({}, rotate)], ["tool", await res({}, tool)], ["wording", await res({}, wording)]] as const) assert.equal(r.at("s"), "", `${name}: ${r.out.slice(0, 1200)}`);
  assert.match(post410.at("s"), /POST \/api\/post with no credential answered 410, expected 401 \(a 410 here would mean writes closed early\)/);
  assert.match(rotate410.at("s"), /POST \/api\/rotate with no credential answered 410, expected 401/);
  assert.match(postCode.at("s"), /the 401 carries a code \('archived'\)/);
  assert.match(tool410.at("s"), /carries a code \('archived'\): writes may have closed early/);
  assert.match(toolWithCode.at("s"), /carries a code \('x'\)/);
  assert.match(treasuryArchived.at("s"), /lacks its pre-archive note/);
  assert.match(treasuryChanged.at("s"), /lacks its pre-archive note/);
  assert.match(guestEnded.at("s"), /promise is 'ended', expected aim/);
  assert.match(guestNote.at("s"), /leads with the archived guest note/);
  assert.match(guest72.at("s"), /target_hours is '72', expected 96/);
});

test("Get-Sha256Hex, run for real, is Node's sha-256 of the UTF-8 text (the digest src/discovery.ts sha256Hex takes), and Test-LeadingNotice is run on the source's own withArchiveLine output: before, after and doubled", (t) => {
  const sample = withArchiveLine("---\nname: x\n---\nBody line\r\nsecond\n", BEFORE);
  const archivedSample = withArchiveLine("---\nname: x\n---\nBody line\n", ARCHIVE_AT);
  const plainSample = withArchiveLine("# Commonhold\n\nbody\n", BEFORE);
  const out = runPs([
    "$ErrorActionPreference = 'Stop'",
    defs,
    `$fm = "---\`nname: x\`n---\`nBody line\`r\`nsecond\`n"`,
    `$noticed = "---\`nname: x\`n---\`n" + $NOTICE_LINE + "\`n\`n" + "Body line\`r\`nsecond\`n"`,
    RES("hash", 'Get-Sha256Hex "cafe x"'),
    RES("hashempty", 'Get-Sha256Hex ""'),
    RES("good", 'Test-LeadingNotice $noticed "d" $true'),
    RES("nofm", 'Test-LeadingNotice ($NOTICE_LINE + "`n`n" + "# Commonhold`n") "d" $false'),
    RES("above", 'Test-LeadingNotice ($NOTICE_LINE + "`n`n" + $noticed) "d" $true'),
    RES("twice", 'Test-LeadingNotice ($noticed + $NOTICE_LINE) "d" $true'),
    RES("none", 'Test-LeadingNotice $fm "d" $true'),
    RES("needfm", 'Test-LeadingNotice ($NOTICE_LINE + "`n`nx") "d" $true'),
    RES("archived", 'Test-LeadingNotice ($ARCHIVED_LINE_FRAGMENT + "`n`nx") "d" $false'),
  ]);
  if (!out) return t.skip("no PowerShell available");
  assert.equal(resAt(out.out, "hash"), createHash("sha256").update("cafe x", "utf8").digest("hex"));
  assert.equal(resAt(out.out, "hashempty"), createHash("sha256").update("", "utf8").digest("hex"));
  assert.equal(resAt(out.out, "good"), "", out.out);
  assert.equal(resAt(out.out, "nofm"), "");
  assert.match(resAt(out.out, "above"), /opens with no YAML front matter block/, "a line above the front matter is not the line after it");
  assert.match(resAt(out.out, "twice"), /2 times/);
  assert.match(resAt(out.out, "none"), /does not carry the notice line as its first line/);
  assert.match(resAt(out.out, "needfm"), /opens with no YAML front matter block/);
  assert.match(resAt(out.out, "archived"), /does not carry the notice line as its first line/);
  // The shape the PowerShell checks assume is the shape the source produces: the line, a blank line, after any front matter.
  assert.ok(sample.startsWith("---\nname: x\n---\n" + NOTICE + "\n\n"));
  assert.ok(plainSample.startsWith(NOTICE + "\n\n"));
  assert.ok(archivedSample.includes(ARCHIVED + "\n\n") && !archivedSample.includes(NOTICE));
});

test("the dry run's text is accurate: it names only GETs, says it sends no POST and no wrangler command, and says it reads the clock again before the bundle", () => {
  const dryStart = script.indexOf('Say "[dry-run]');
  const dryEnd = script.indexOf("exit 0", dryStart);
  assert.ok(dryStart >= 0 && dryEnd > dryStart && dryEnd < script.indexOf("# BEGIN-DEPLOY-AND-POLL"), "the dry-run block ends in exit 0 before the deploy block");
  const dry = script.slice(dryStart, dryEnd);
  assert.match(dry, /Every live read was a GET: \/api\/attest \(also read for the server's clock\), \/api\/official and \/api\/proposals/);
  assert.match(dry, /It sent NO POST, no JSON-RPC body, no wrangler command at all/);
  assert.match(dry, /read the server's clock again immediately before the bundle and stop at or after/);
  const before = code.slice(0, code.indexOf("if ($DryRun)"));
  assert.equal(/Get-PostAnswer|Get-JsonPost|Test-RouteRefusals|Test-InitializeNotice|Test-McpPostStillAuthRefused/.test(before.slice(before.indexOf("# 0a"))), false, "nothing before the dry-run exit POSTs");
});
