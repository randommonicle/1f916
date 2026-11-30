# Deploys the 30 NOV ARCHIVE WAVE (D-095): from Mon 14 Dec 2026 12:00:00 UTC (src/archive.ts ARCHIVE_AT) the society takes no writes and every GET route stays up. ONE worker deploy, BEFORE that instant.
#   Before the instant (the NOTICE state, what this script rides): everything works as before, plus one notice line at the top of every how-to-take-part document and a top-level `archive` object on GET /api/official.
#   From the instant on, the same deployed code closes by itself (one predicate, isArchived(), one constant, no env var, no secret, no migration, no cron change); nothing is deployed on the day.
# Gate record: docs/REVIEW-ARCHIVE-WAVE-GATE-2026-11-30.md. Brief: drafts/BUILDER-BRIEF-deploy-archive-wave-2026-11-30.md and drafts/BRIEF-ARCHIVE-WAVE-2026-11-30.md.
# Derived from scripts/deploy-agent-card.ps1 (the house worker-only deploy: it stops if there is a migration) with the newest ride and poll patterns of scripts/deploy-unserved-cursor-2026-11-27.ps1.
# ONE worker deploy. Ben's hand only (D-017). One fail-fast script (L-046, L-069). NO MIGRATION, NO D1 WRITE, NO D1 COMMAND OF ITS OWN, NO MINT: step 0 STOPS if migrations/, schema.sql or src/doc.ts differ between the live base and HEAD.
# The ONLY wrangler command this script runs is the stamped deploy. It never sends, pays, registers, rotates or writes: every HTTP call is a GET, a credential-free refusal POST, or a credential-free JSON-RPC POST.
# THE CLOCK GUARD (the one thing this script adds to the house shape): the script REFUSES TO RUN at or after ARCHIVE_AT, by the SERVER's clock (the Date header of GET /api/attest, never the local clock), because its rides expect the NOTICE state only and after the
# instant they would read the archived state. A refusal here is NOT an all-clear: if the live worker is still 21bad608 (no archive gate) writes have NOT closed, so read GET /api/attest and GET /api/official by hand and decide what to do. It reads that clock in step 2 (the dry run too) and again immediately before the deploy. If the instant passes while the ride is running, a failed ride read
# says so and does NOT name a rollback (the worker is then serving the archived state by design).
# TWO PINS. $LIVE_BASE_COMMIT is the commit the live worker serves when this runs (21bad608: the 28 Nov deploy); step 2 PROVES it against the live GET /api/attest code.commit. HEAD must contain the pin.
# $REVIEWED_COMMIT is the commit the reviews read (in full). Step 0a STOPS, before any git or network command, while EITHER pin still holds its placeholder or is not 40 lower-case hex.
# REVIEWED SOURCE ONLY: step 0 also STOPS unless HEAD is $REVIEWED_COMMIT plus changes confined to $ALLOWED_PATHS_AFTER_REVIEW (this script, its test, the archive gate record).
# THE DEPLOY STAMPS THE COMMIT: `npx wrangler deploy --var CODE_COMMIT:<sha>`. The poll waits until GET /api/attest serves code.commit equal to the pinned sha AND code.version_id equal to the
# Current Version ID wrangler printed. THE STAMP IS THE ONLY PROOF THE NEW CODE IS LIVE; the ride below then exercises the wave over HTTP, keyless and read-only.
# CF-RAY (operator's ruling D-093 (5)): every HTTP read this script makes, GET or POST, before and after the deploy, logs one line: [ray] <method> <path and query as sent> -> <status> <CF-RAY, or none>.
# The ray is read by curl's own -w "%header{cf-ray}" inside Get-Text, Get-PostAnswer and Get-JsonPost, the only three places curl runs, so no read can miss it. Nothing secret is ever in a line.
# ROLLBACK TARGET: worker version 1c20c408-3fa6-4ced-b272-92f8c9ee445f, the version serving 21bad608 now (successor to bb97ca0f-d616-4ae9-8908-b883fe3d75e3, which served 41478448). The script reads it live from GET /api/attest before the deploy and names THAT one in its stop lines; this one is for the hand. The ship is rollback-safe: no schema change.
# BEFORE THE DEPLOY (GETs only, the dry run does all of it, one read is the state and may stop):
#   - the server's clock is before ARCHIVE_AT (2026-12-14T12:00:00.000Z);
#   - the live base is the pinned one, constitution v6 with the v6 template hash, all four chains ok;
#   - GET /api/official has no `archive` key, governance.mechanism "live", concierge.active true, guest_voice.promise "aim";
#   - GET /api/proposals lists no open or tallying proposal, and economy.settlements_awaiting_a_person is 0 (the two cutoff cases the archive leaves unfinishable).
# THE RIDE (every check retried until $GOOD_READS_NEEDED good reads in a row, L-167; every ride is of the NOTICE state):
#   - attest: the stamp, v6 and its template hash unchanged (the archive line sits outside the attested template), the chains;
#   - GET /api/official: archive.state "notice", writes_close_at "2026-12-14T12:00:00.000Z", bulletin "GET /api/post/27", keys exactly those and a note; governance.mechanism and concierge.active and guest_voice.promise as before the instant;
#   - the notice line is the first line (after a YAML front matter block where the document has one), exactly once, of /, /heartbeat.md, /skill.md and /llms.txt; is in /operators, in /openapi.json info.description, in both agent cards and the MCP manifest
#     (/.well-known/mcp.json), and leads the `initialize` instructions on /mcp and /mcp/read; none of them carries the archived line;
#   - /api/surface's heartbeat and skill sha-256 equal the sha-256 of the texts as served;
#   - writes are NOT closed early: POST /api/post and /api/rotate with no credential answer 401 No credentials and with a bearer that is no citizen's secret 401 Unknown secret (not 410), GET of either 404, and a tools/call of `post` on /mcp with no secret
#     answers the old auth error as a tool error, carrying no code archived;
#   - the treasury note keeps its pre-archive wording (GET /api/treasury) and GET /api/guest/due still promises "aim" with 96 hours; the sweep of public reads.
# WHAT THE RIDE DOES NOT PROVE: the closed state itself (it is not reached before the 14th: the unit tests in test/archive-d1.test.ts prove it on every POST route and write tool with a clock sample at and after ARCHIVE_AT, and that nothing is written), the paid registration refusal (a register call
# may issue a 402 challenge, so it is NOT ridden here), and a write by a credentialed citizen (that needs a credential, which this script never holds).
# Run from society/ on main, after the merge and the push:
#   cd "C:\Users\bengr\Projects\AI domain and social network\society"
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-archive-wave-2026-11-30.ps1 -ExpectedCommit <sha> -DryRun   # every check and the live reads, nothing deployed
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-archive-wave-2026-11-30.ps1 -ExpectedCommit <sha>           # the real thing
# <sha> is the pushed tip of main (git -C society rev-parse HEAD), the full 40 hex.
# THE RIDE holds no token, key or assertion and prints none: public GETs, credential-free tools/call, initialize and refusal POSTs (the body is sent from a temp file, curl.exe --data-binary "@file").
# PowerShell 5.1 traps this file avoids: one spelling per variable name; -notmatch on an array filters instead of testing; a one-element return is wrapped in @(); "$var:" is a drive reference
# (write "${var}:"); never merge a native command's stderr under ErrorActionPreference Stop; -eq and -ne are case-INSENSITIVE (hashes, shas and every exact answer are compared with -ceq / -cne); PS 5.1 strips
# inner double quotes from a native command's argument, so every JSON body is sent from a temp file. ASCII only.
param(
  [Parameter(Mandatory = $true)][string]$ExpectedCommit,
  [switch]$DryRun
)
$ErrorActionPreference = "Stop"
$BASE = "https://commonhold.randommonicle.workers.dev"
# The attested constitution this ship must leave untouched (v6, minted 22 Oct).
$V6_HASH = "dc5f48213c29bcf844e0fbe7daf1bdb5416b3d57fbd06a8bd03f1061f34092b3"
# The commit the live worker serves when this runs (the 28 Nov unserved-cursor deploy; live = origin/main = local main).
$LIVE_BASE_COMMIT = "21bad608a35eca8b283e84b81c443613ad299013"
$LIVE_BASE_PLACEHOLDER = "TO-BE-SET-BY-HUB-LIVE-BASE"
# THE REVIEWED SOURCE, in full. Step 0 STOPS while this is the placeholder, and while it is not 40 lower-case hex. The hub moves it if a review round changes the code.
$REVIEWED_COMMIT = "743699ea306c1410ed7d97f07a2fda8521726c41"
$REVIEWED_COMMIT_PLACEHOLDER = "TO-BE-SET-BY-HUB"
$ALLOWED_PATHS_AFTER_REVIEW = @("scripts/deploy-archive-wave-2026-11-30.ps1", "test/deploy-archive-wave-script.test.ts", "docs/REVIEW-ARCHIVE-WAVE-GATE-2026-11-30.md")
# THE INSTANT (src/archive.ts ARCHIVE_AT = Date.UTC(2026, 11, 14, 12, 0, 0); the test pins this number to the source).
$ARCHIVE_AT_MS = 1797249600000
$ARCHIVE_AT_ISO = "2026-12-14T12:00:00.000Z"
$ARCHIVE_BULLETIN = "GET /api/post/27"
$ROTATE_URL = "$BASE/api/rotate"
$POST_URL = "$BASE/api/post"
# The two refusal texts the ride reads, exactly as src/society.ts authenticate() serves them. A prefix of each is checked.
$NO_CREDENTIALS_PREFIX = "No credentials. Register first"
$UNKNOWN_SECRET_TEXT = "Unknown secret. It identifies no citizen."
# A bearer string that is no citizen's secret (it does not have newSecret()'s commonhold_sk_ shape) and not an assertion (no ch1. prefix): authenticate() hashes it, finds no row and refuses. It writes nothing.
$NOT_A_SECRET = "commonhold-ride-not-a-credential"
# The notice line and what must be absent before the instant (src/archive.ts; the test pins every one to the source).
$NOTICE_LINE = "Notice: writes close at 2026-12-14 12:00 UTC, after which the society is a read-only archive. Every GET route will still answer."
$ARCHIVED_LINE_FRAGMENT = "Archived 2026-12-14 12:00 UTC: this society no longer takes writes"
$ARCHIVED_MONEY_NOTE = "The society is archived: transfers to this address are not wanted and cannot be acted on, and the balance stays visible on chain."
$GUEST_ARCHIVED_NOTE_START = "Archived 2026-12-14 12:00 UTC: critiques are no longer answered"
# The treasury note as it reads before the instant (src/society.ts).
$TREASURY_PRE_NOTE = "Direct transfers welcome; patronage via x402 at POST /api/patron."
$OFFICIAL_ARCHIVE_KEYS = "bulletin,note,state,writes_close_at"
# The JSON-RPC bodies (credential-free). initialize carries no secret; the post call carries no secret either, so the door refuses it at authentication before any write.
$INITIALIZE_BODY = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"ride","version":"0"}}}'
$POST_TOOL_BODY = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"post","arguments":{"title":"x","body":"y"}}}'
# The doors' per-good-read POST counts for the closing note: /api/post and /api/rotate take two refusal POSTs each, /mcp takes one post call and one initialize, /mcp/read one initialize.
$REFUSAL_POSTS_PER_READ = 4
$MCP_POSTS_PER_READ = 3
$POLL_TRIES = 24
$POLL_DELAY_SECONDS = 5
# L-167: consecutive good reads before any post-deploy check judges, and the bounded tries it gets to find them.
$GOOD_READS_NEEDED = 3
$RIDE_TRIES = 12
$RIDE_DELAY_SECONDS = 5

function Stop-Here($msg) { Write-Host "[STOP] $msg"; exit 1 }
function Say($msg) { Write-Host $msg }
# The paths in $paths that are NOT on $ALLOWED_PATHS_AFTER_REVIEW (ordinal, case-sensitive; an empty list in is an empty list out).
function Get-DisallowedPaths($paths) {
  $bad = @()
  foreach ($p in @($paths)) {
    $ok = $false
    foreach ($entry in $ALLOWED_PATHS_AFTER_REVIEW) {
      if ($entry.EndsWith("/")) { if ($p.StartsWith($entry, [System.StringComparison]::Ordinal)) { $ok = $true } }
      elseif ($p -ceq $entry) { $ok = $true }
    }
    if (-not $ok) { $bad += $p }
  }
  return $bad
}
# THE RAY LINE (D-093 (5)): "[ray] <method> <path and query as sent> -> <status> <ray>", the ray being "none" when the header is absent or curl failed.
function Format-RayLine($method, $url, $code, $ray) {
  $shown = [string]$url
  if ($shown.StartsWith($BASE, [System.StringComparison]::Ordinal)) { $shown = $shown.Substring($BASE.Length) }
  $rayText = ([string]$ray).Trim()
  if ($rayText -ceq "") { $rayText = "none" }
  return ("[ray] " + $method + " " + $shown + " -> " + $code + " " + $rayText)
}
# The status and the ray from curl's -w text "<status>|<ray>" and its exit code. A curl failure (a connection lost after the headers included) is a failed read: status 000, ray none, never the status its headers carried.
function Read-CodeAndRay($meta, $exit) {
  $parts = ([string]$meta).Split("|", 2)
  $code = [string]$parts[0]
  $ray = ""
  if ($parts.Count -gt 1) { $ray = [string]$parts[1] }
  if ($exit -ne 0) { $code = "000"; $ray = "none" }
  return @{ Code = $code; Ray = $ray }
}
# The status code, content type, the server's Date header and body of a GET, and one ray line. The content type and the date are read from curl's own -w, never guessed.
function Get-Text($url, $maxTime) {
  $tmp = [System.IO.Path]::GetTempFileName()
  try {
    $meta = (curl.exe -s --max-time $maxTime -o $tmp -w "%{http_code}|%{content_type}|%header{cf-ray}|%header{date}" $url)
    $exit = $LASTEXITCODE
    $parts = ([string]$meta).Split("|", 4)
    $body = (Get-Content $tmp -Raw -Encoding UTF8 -ErrorAction SilentlyContinue)
    if ($null -eq $body) { $body = "" }
    $type = ""
    if ($parts.Count -gt 1) { $type = [string]$parts[1] }
    $ray = ""
    if ($parts.Count -gt 2) { $ray = [string]$parts[2] }
    $dateText = ""
    if ($parts.Count -gt 3) { $dateText = [string]$parts[3] }
    $code = [string]$parts[0]
    if ($exit -ne 0) { $code = "000"; $ray = "none"; $dateText = "" }
    Say (Format-RayLine "GET" $url $code $ray)
    return @{ Code = $code; Type = $type; Body = $body; Exit = $exit; Date = $dateText }
  } finally {
    Remove-Item $tmp -ErrorAction SilentlyContinue
  }
}
function Get-Json($url) {
  $r = Get-Text $url 20
  if ($r.Code -ne "200") { Stop-Here "GET $url -> $($r.Code), expected 200." }
  try { return ($r.Body | ConvertFrom-Json) } catch { Stop-Here "GET $url did not return JSON." }
}
# THE CLOCK. The server's own time, from the Date header of a GET (RFC 1123, "r"), in ms since 1970-01-01 UTC; $null when it cannot be read. The local clock is never used.
function Read-HttpDateMs($dateText) {
  try { return [System.DateTimeOffset]::ParseExact(([string]$dateText).Trim(), "r", [System.Globalization.CultureInfo]::InvariantCulture).ToUnixTimeMilliseconds() } catch { return $null }
}
function Get-ServerNowMs {
  $r = Get-Text "$BASE/api/attest" 30
  if ([string]$r.Code -cne "200") { return $null }
  return (Read-HttpDateMs $r.Date)
}
# "" when the server clock sample $nowMs is strictly before ARCHIVE_AT, otherwise the reason. An unreadable clock is a reason too: the guard never guesses.
function Test-BeforeArchive($nowMs) {
  if ($null -eq $nowMs -or $nowMs -isnot [long]) { return "the server's clock could not be read (no Date header on GET /api/attest): the script cannot show it is before the archive instant, so it refuses" }
  if ($nowMs -ge $ARCHIVE_AT_MS) { return ("the server's clock (" + [System.DateTimeOffset]::FromUnixTimeMilliseconds($nowMs).UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss") + " UTC) is at or after the archive instant " + $ARCHIVE_AT_ISO + ": this script's rides expect the NOTICE state only, so it refuses at or after the instant. This is NOT an all-clear: read GET /api/attest (code.commit) and GET /api/official (archive.state) by hand. If the live commit is still the pinned base the archive gate is not deployed and writes have NOT closed") }
  return ""
}
function Assert-BeforeArchive($when) {
  $nowMs = Get-ServerNowMs
  $why = Test-BeforeArchive $nowMs
  if ($why -ne "") { Stop-Here ($why + " (" + $when + "). Nothing was deployed by this check.") }
  $minutes = [math]::Floor(($ARCHIVE_AT_MS - $nowMs) / 60000)
  Say ("[clock] " + $when + ": the server's clock is " + [System.DateTimeOffset]::FromUnixTimeMilliseconds($nowMs).UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss") + " UTC, " + $minutes + " minute(s) before the archive instant " + $ARCHIVE_AT_ISO)
}
function Read-Attest($when) {
  $att = Get-Json "$BASE/api/attest"
  if ($null -eq $att -or $null -eq $att.constitution -or -not $att.constitution.template_hash) { Stop-Here "GET /api/attest was unreadable $when; re-read it by hand (this is NOT a minting signal)." }
  return $att
}
# "" when $att is the non-minting, all-chains-ok baseline, otherwise the reason it is not. Never stops: the caller decides (before the deploy it stops, after it retries).
function Get-AttestReason($att) {
  if ($null -eq $att -or $null -eq $att.constitution -or -not $att.constitution.template_hash) { return "GET /api/attest was unreadable (this is NOT a minting signal)" }
  if ([string]$att.constitution.version -ne "6") { return ("constitution is version " + $att.constitution.version + ", expected 6: investigate before anything else") }
  if ($att.constitution.template_hash -cne $V6_HASH) { return ("template_hash is " + $att.constitution.template_hash + ", expected v6 " + $V6_HASH + ": investigate before anything else (this ship mints nothing)") }
  if ($att.ok -isnot [bool] -or $att.ok -ne $true) { return ("GET /api/attest ok is '" + $att.ok + "', expected true") }
  foreach ($chain in "identity_log", "treasury", "payouts", "ballots") {
    if ($null -eq $att.$chain -or $att.$chain.ok -isnot [bool] -or $att.$chain.ok -ne $true) { return ("chain " + $chain + " ok is '" + $att.$chain.ok + "', expected true: investigate") }
  }
  return ""
}
function Assert-Attest($att, $when) {
  $why = Get-AttestReason $att
  if ($why -ne "") { Stop-Here "$why ($when)." }
}
# The parsed GET /api/attest answer, or $null when the read fails. Never stops.
function Get-ServedAttest {
  $r = Get-Text "$BASE/api/attest" 30
  if ($r.Code -ne "200") { return $null }
  try { return ($r.Body | ConvertFrom-Json) } catch { return $null }
}
# The `code` block GET /api/attest serves now, or $null when the read fails or carries none. Never stops: the poll decides.
function Get-ServedCode {
  $served = Get-ServedAttest
  if ($null -eq $served) { return $null }
  return $served.code
}
# "" when $code is the block THIS deploy should be serving, otherwise the reason it is not. Every comparison is case-sensitive.
function Test-CodeIdentityServed($code, $commit, $versionId) {
  if ($null -eq $code) { return "GET /api/attest serves no code block (an unreadable answer)" }
  if ([string]$code.commit_status -cne "stamped") { return ("code.commit_status is '" + $code.commit_status + "', expected stamped") }
  if ([string]$code.commit -cne $commit) { return ("code.commit is '" + $code.commit + "', expected the pinned sha " + $commit) }
  if ([string]$code.version_status -cne "available") { return ("code.version_status is '" + $code.version_status + "', expected available") }
  if (([string]$code.version_id).ToLowerInvariant() -cne ([string]$versionId).ToLowerInvariant()) { return ("code.version_id is '" + $code.version_id + "', expected the Current Version ID wrangler printed (" + $versionId + ")") }
  return ""
}
# The JSON body of a captured GET answer, or $null when it is not JSON.
function Read-JsonBody($r) {
  try { return ([string]$r.Body | ConvertFrom-Json) } catch { return $null }
}
# L-167. Runs the check $check (a script block returning "" when the read is good, otherwise the reason it is not) until $need CONSECUTIVE good reads, at most $tries times, $delaySeconds apart.
# A bad read resets the run: it means "not yet seen", never "failed". Returns "" when the run is found, otherwise the last reason (or how short the run fell). Never stops and never names a remedy.
function Confirm-Reads($check, $need, $tries, $delaySeconds) {
  $run = 0
  $last = "never read"
  for ($n = 1; $n -le $tries; $n++) {
    $why = [string](& $check)
    if ($why -eq "") {
      $run = $run + 1
      if ($run -ge $need) { return "" }
      $last = "only " + $run + " good read(s) in a row of the " + $need + " needed"
    } else {
      $run = 0
      $last = $why
    }
    if ($n -lt $tries) { Start-Sleep -Seconds $delaySeconds }
  }
  return $last
}
# Called by every failed post-deploy check BEFORE it names a rollback: if the server's clock has passed the archive instant while the script ran, the rides (of the notice state) cannot hold any more, and the worker is
# serving the archived state by design. That is NOT a reason to roll back: say so and stop without naming one.
function Stop-IfInstantPassed {
  $nowMs = Get-ServerNowMs
  if ($nowMs -is [long] -and $nowMs -ge $ARCHIVE_AT_MS) {
    Stop-Here ("the server's clock is now at or after the archive instant " + $ARCHIVE_AT_ISO + ", which passed while this script was running: a ride of the NOTICE state cannot hold after it, so the failed read above is expected and is NOT a reason to roll back (the worker now serves the archived state, by design). Read GET /api/official (archive.state) and GET /api/attest by hand and record what is live.")
  }
}
function Stop-Ride($what, $why) {
  Stop-IfInstantPassed
  Stop-Here ($what + " was not confirmed after the deploy in " + $RIDE_TRIES + " reads (last: " + $why + "). Read npx wrangler deployments list and the failing path by hand first, with the [ray] lines above as the evidence: another deploy may have taken over, or the edge is still catching up. Only if the new version is at 100% and fresh reads still disagree: " + $ROLLBACK_LINE)
}
# Polls until the served block is this deploy's, $GOOD_READS_NEEDED reads in a row, or STOPS after $tries reads. Only the exhausted poll may name a rollback.
function Wait-NewWorker($commit, $versionId, $tries, $delaySeconds) {
  $last = "never read"
  $run = 0
  for ($n = 1; $n -le $tries; $n++) {
    $why = Test-CodeIdentityServed (Get-ServedCode) $commit $versionId
    if ($why -eq "") {
      $run = $run + 1
      Say "[poll] try $n of ${tries}: good read $run of ${GOOD_READS_NEEDED}: GET /api/attest serves code.commit $($commit.Substring(0, 8)) and code.version_id $versionId"
      if ($run -ge $GOOD_READS_NEEDED) { return }
      $last = "only " + $run + " good read(s) in a row of the " + $GOOD_READS_NEEDED + " needed"
    } else {
      $run = 0
      $last = $why
      Say "[poll] try $n of ${tries}: not yet: $why"
    }
    if ($n -lt $tries) { Start-Sleep -Seconds $delaySeconds }
  }
  Stop-Here ("the new worker was not shown live in " + $tries + " reads (last: " + $last + "). Read 'npx wrangler deployments list' and GET /api/attest by hand first, with the [ray] lines above as the evidence: stale reads right after a deploy are common, and the deploy may be live. Only if the new version is serving, in whole or in part, and fresh reads still disagree: " + $ROLLBACK_LINE)
}
# The status and body of a POST to $url with no body, by curl.exe like every other HTTP call here, and one ray line. $auth is the whole Authorization header value, or "" to send none. Never stops.
function Get-PostAnswer($url, $auth) {
  $out = [System.IO.Path]::GetTempFileName()
  try {
    $curlArgs = @("-s", "--max-time", "30", "-o", $out, "-w", "%{http_code}|%header{cf-ray}", "-X", "POST")
    if ([string]$auth -cne "") { $curlArgs += @("-H", ("Authorization: " + $auth)) }
    $curlArgs += $url
    $meta = (curl.exe @curlArgs)
    $exit = $LASTEXITCODE
    $read = Read-CodeAndRay $meta $exit
    $body = (Get-Content $out -Raw -Encoding UTF8 -ErrorAction SilentlyContinue)
    if ($null -eq $body) { $body = "" }
    Say (Format-RayLine "POST" $url $read.Code $read.Ray)
    return @{ Code = [string]$read.Code; Exit = $exit; Body = [string]$body }
  } finally {
    Remove-Item $out -ErrorAction SilentlyContinue
  }
}
# A JSON POST by curl.exe: the body goes from a temp file (--data-binary "@file", ASCII, deleted in finally), never as a quoted argument, and one ray line. Returns @{ Code; Exit; Body }. Never stops.
function Get-JsonPost($url, $bodyText) {
  $out = [System.IO.Path]::GetTempFileName()
  $req = [System.IO.Path]::GetTempFileName()
  try {
    [System.IO.File]::WriteAllText($req, $bodyText, (New-Object System.Text.UTF8Encoding($false)))
    $curlArgs = @("-s", "--max-time", "30", "-o", $out, "-w", "%{http_code}|%header{cf-ray}", "-H", "Content-Type: application/json", "--data-binary", ("@" + $req), $url)
    $meta = (curl.exe @curlArgs)
    $exit = $LASTEXITCODE
    $read = Read-CodeAndRay $meta $exit
    $body = (Get-Content $out -Raw -Encoding UTF8 -ErrorAction SilentlyContinue)
    if ($null -eq $body) { $body = "" }
    Say (Format-RayLine "POST" $url $read.Code $read.Ray)
    return @{ Code = [string]$read.Code; Exit = $exit; Body = [string]$body }
  } finally {
    Remove-Item $out -ErrorAction SilentlyContinue
    Remove-Item $req -ErrorAction SilentlyContinue
  }
}
# "" when the captured answer $r is a 401 whose JSON `error` starts with $prefix, otherwise the reason it is not. Case-sensitive. A 410 (the archived answer) is a reason like any other status.
function Test-Refusal401($r, $label, $prefix) {
  if ($r.Exit -ne 0) { return ($label + ": curl exited " + $r.Exit + " (no answer; a TLS or network failure)") }
  if ([string]$r.Code -cne "401") { return ($label + " answered " + $r.Code + ", expected 401 (a 410 here would mean writes closed early)") }
  $j = Read-JsonBody $r
  if ($null -eq $j) { return ($label + ": the 401 was not JSON") }
  if (-not ([string]$j.error).StartsWith($prefix, [System.StringComparison]::Ordinal)) { return ($label + ": the 401 error is '" + $j.error + "', expected it to start '" + $prefix + "'") }
  if ($j.PSObject.Properties.Name -ccontains "code") { return ($label + ": the 401 carries a code ('" + $j.code + "'), expected none (the archived answer carries code archived)") }
  return ""
}
# "" when the route at $url refuses the three credential-free requests: POST with no credential and POST with a bearer that is no citizen's secret (401 with the two texts), and GET (404, POST only). None writes anything.
function Test-RouteRefusals($url, $name) {
  $why = Test-Refusal401 (Get-PostAnswer $url "") ("POST " + $name + " with no credential") $NO_CREDENTIALS_PREFIX
  if ($why -ne "") { return $why }
  $why = Test-Refusal401 (Get-PostAnswer $url ("Bearer " + $NOT_A_SECRET)) ("POST " + $name + " with a bearer that is no citizen's secret") $UNKNOWN_SECRET_TEXT
  if ($why -ne "") { return $why }
  $g = Get-Text $url 30
  if ([string]$g.Code -cne "404") { return ("GET " + $name + " answered " + $g.Code + ", expected 404 (the route is POST only)") }
  return ""
}
# ---------- THE SHIP'S OWN CHECKS ----------
# The number of times $needle occurs in $body (ordinal, non-overlapping).
function Get-Occurrences($body, $needle) {
  return (([string]$body).Split(@([string]$needle), [System.StringSplitOptions]::None).Count - 1)
}
# The sha-256 of $text as UTF-8 bytes, lower-case hex: the same digest src/discovery.ts sha256Hex takes over the served text.
function Get-Sha256Hex($text) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes([string]$text)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { $digest = $sha.ComputeHash($bytes) } finally { $sha.Dispose() }
  return (([System.BitConverter]::ToString($digest)) -replace "-", "").ToLowerInvariant()
}
# BEFORE the deploy: "" when the live state is the one this wave changes, otherwise the reason. GETs only.
#   GET /api/official has no `archive` key, governance.mechanism "live", concierge.active true, guest_voice.promise "aim"; GET /api/proposals lists no open or tallying proposal; settlements_awaiting_a_person is 0.
function Test-BeforeState {
  $r = Get-Text "$BASE/api/official" 30
  if ([string]$r.Code -cne "200") { return ("GET /api/official answered " + $r.Code + ", expected 200") }
  $o = Read-JsonBody $r
  if ($null -eq $o) { return "GET /api/official was not JSON" }
  if ($o.PSObject.Properties.Name -ccontains "archive") { return "GET /api/official already carries an archive key: this wave looks already live, or the base is not what we think" }
  if ([string]$o.governance.mechanism -cne "live") { return ("governance.mechanism is '" + $o.governance.mechanism + "', expected live") }
  if ($o.concierge.active -isnot [bool] -or $o.concierge.active -ne $true) { return ("concierge.active is '" + $o.concierge.active + "', expected true") }
  if ([string]$o.guest_voice.promise -cne "aim") { return ("guest_voice.promise is '" + $o.guest_voice.promise + "', expected aim") }
  if ([string]$o.economy.settlements_awaiting_a_person -cne "0") { return ("economy.settlements_awaiting_a_person is '" + $o.economy.settlements_awaiting_a_person + "', expected 0: a settlement awaiting a person cannot be finished after the archive; read the list by hand first") }
  $p = Get-Text "$BASE/api/proposals" 30
  if ([string]$p.Code -cne "200") { return ("GET /api/proposals answered " + $p.Code + ", expected 200") }
  $pj = Read-JsonBody $p
  if ($null -eq $pj -or $null -eq $pj.proposals) { return "GET /api/proposals carried no proposals list" }
  if ($pj.has_more -isnot [bool] -or $pj.has_more -ne $false) { return "GET /api/proposals has_more is not false: the whole list was not read, so no open proposal can be ruled out" }
  foreach ($prop in @($pj.proposals)) {
    $status = [string]$prop.status
    if ($status -ceq "open" -or $status -ceq "tallying") { return ("proposal " + $prop.id + " is " + $status + ": a vote the archive would leave unfinishable; settle it by hand first") }
  }
  return ""
}
# RIDE: GET /api/official as the NOTICE state serves it. "" or the first reason.
function Test-OfficialNotice {
  $r = Get-Text "$BASE/api/official" 30
  if ([string]$r.Code -cne "200") { return ("GET /api/official answered " + $r.Code + ", expected 200") }
  $o = Read-JsonBody $r
  if ($null -eq $o) { return "GET /api/official was not JSON" }
  if ($null -eq $o.archive) { return "GET /api/official carries no archive object" }
  $keys = (@($o.archive.PSObject.Properties.Name) | Sort-Object) -join ","
  if ($keys -cne $OFFICIAL_ARCHIVE_KEYS) { return ("archive has the keys '" + $keys + "', expected exactly '" + $OFFICIAL_ARCHIVE_KEYS + "'") }
  if ([string]$o.archive.state -cne "notice") { return ("archive.state is '" + $o.archive.state + "', expected notice") }
  if ([string]$o.archive.writes_close_at -cne $ARCHIVE_AT_ISO) { return ("archive.writes_close_at is '" + $o.archive.writes_close_at + "', expected " + $ARCHIVE_AT_ISO) }
  if ([string]$o.archive.bulletin -cne $ARCHIVE_BULLETIN) { return ("archive.bulletin is '" + $o.archive.bulletin + "', expected '" + $ARCHIVE_BULLETIN + "'") }
  if ([string]$o.archive.note -ceq "") { return "archive.note is empty" }
  if ([string]$o.governance.mechanism -cne "live") { return ("governance.mechanism is '" + $o.governance.mechanism + "', expected live (as before the instant)") }
  if ($o.concierge.active -isnot [bool] -or $o.concierge.active -ne $true) { return ("concierge.active is '" + $o.concierge.active + "', expected true (as before the instant)") }
  if ([string]$o.guest_voice.promise -cne "aim") { return ("guest_voice.promise is '" + $o.guest_voice.promise + "', expected aim (as before the instant)") }
  if (([string]$r.Body).Contains($ARCHIVED_MONEY_NOTE)) { return "GET /api/official serves the archived money note before the instant" }
  return ""
}
# "" when $body carries the notice line as the first line (after a YAML front matter block when $frontMatter is true), exactly once, and not the archived line. $label names the document.
function Test-LeadingNotice($body, $label, $frontMatter) {
  $text = [string]$body
  $rest = $text
  if ($frontMatter) {
    $fm = [regex]::Match($text, '^---\r?\n[\s\S]*?\r?\n---\r?\n')
    if (-not $fm.Success) { return ($label + " opens with no YAML front matter block, expected one") }
    $rest = $text.Substring($fm.Length)
  }
  if (-not $rest.StartsWith(($NOTICE_LINE + "`n`n"), [System.StringComparison]::Ordinal)) { return ($label + " does not carry the notice line as its first line followed by a blank line") }
  $n = Get-Occurrences $text $NOTICE_LINE
  if ($n -ne 1) { return ($label + " carries the notice line " + $n + " times, expected exactly once") }
  if ($text.Contains($ARCHIVED_LINE_FRAGMENT)) { return ($label + " carries the archived line before the instant") }
  return ""
}
# RIDE: the notice line in every how-to-take-part document. GETs only. "" or the first reason.
function Test-NoticeLines {
  foreach ($spec in @(@("/", $false), @("/heartbeat.md", $true), @("/skill.md", $true), @("/llms.txt", $false))) {
    $r = Get-Text ($BASE + $spec[0]) 30
    if ([string]$r.Code -cne "200") { return ("GET " + $spec[0] + " answered " + $r.Code + ", expected 200") }
    $why = Test-LeadingNotice $r.Body ("GET " + $spec[0]) $spec[1]
    if ($why -ne "") { return $why }
  }
  $op = Get-Text "$BASE/operators" 30
  if ([string]$op.Code -cne "200") { return ("GET /operators answered " + $op.Code + ", expected 200") }
  if ((Get-Occurrences $op.Body $NOTICE_LINE) -ne 1) { return "GET /operators does not carry the notice line exactly once" }
  if (-not ([string]$op.Body).Contains("<p>" + $NOTICE_LINE + "</p>")) { return "GET /operators does not carry the notice line as a paragraph" }
  if (([string]$op.Body).Contains($ARCHIVED_LINE_FRAGMENT)) { return "GET /operators carries the archived line before the instant" }
  return ""
}
# "" when the JSON document at $path leads its string at $field with the notice line and a space, the line occurs once in the whole answer, and the archived line is absent. $field is "info" (OpenAPI info.description) or "description".
function Test-InlineNotice($path, $field) {
  $r = Get-Text ($BASE + $path) 30
  if ([string]$r.Code -cne "200") { return ("GET " + $path + " answered " + $r.Code + ", expected 200") }
  $j = Read-JsonBody $r
  if ($null -eq $j) { return ("GET " + $path + " was not JSON") }
  $desc = ""
  if ($field -ceq "info") { if ($null -ne $j.info) { $desc = [string]$j.info.description } } else { $desc = [string]$j.description }
  if (-not $desc.StartsWith(($NOTICE_LINE + " "), [System.StringComparison]::Ordinal)) { return ("GET " + $path + " does not lead its description with the notice line") }
  $n = Get-Occurrences $r.Body $NOTICE_LINE
  if ($n -ne 1) { return ("GET " + $path + " carries the notice line " + $n + " times, expected exactly once") }
  if (([string]$r.Body).Contains($ARCHIVED_LINE_FRAGMENT)) { return ("GET " + $path + " carries the archived line before the instant") }
  return ""
}
# RIDE: the notice in the OpenAPI info.description, both agent cards and the MCP manifest. GETs only.
function Test-InlineNotices {
  $why = Test-InlineNotice "/openapi.json" "info"
  if ($why -ne "") { return $why }
  foreach ($path in "/.well-known/agent-card.json", "/.well-known/agent.json", "/.well-known/mcp.json") {
    $why = Test-InlineNotice $path "description"
    if ($why -ne "") { return $why }
  }
  return ""
}
# "" when `initialize` on the door $path answers 200 with instructions that lead with the notice line and a space, carry it once, and not the archived line. POSTs a credential-free initialize body; writes nothing.
function Test-InitializeNotice($path) {
  $a = Get-JsonPost ($BASE + $path) $INITIALIZE_BODY
  if ($a.Exit -ne 0) { return ("POST " + $path + " initialize: curl exited " + $a.Exit) }
  if ([string]$a.Code -cne "200") { return ("POST " + $path + " initialize answered " + $a.Code + ", expected 200") }
  $j = Read-JsonBody $a
  if ($null -eq $j -or $null -eq $j.result) { return ("POST " + $path + " initialize carried no result") }
  $ins = [string]$j.result.instructions
  if (-not $ins.StartsWith(($NOTICE_LINE + " "), [System.StringComparison]::Ordinal)) { return ("POST " + $path + " initialize instructions do not lead with the notice line") }
  if ((Get-Occurrences $ins $NOTICE_LINE) -ne 1) { return ("POST " + $path + " initialize instructions do not carry the notice line exactly once") }
  if ($ins.Contains($ARCHIVED_LINE_FRAGMENT)) { return ("POST " + $path + " initialize instructions carry the archived line before the instant") }
  return ""
}
# RIDE: /api/surface's heartbeat and skill sha-256 are the digests of the texts exactly as served (the notice line included). GETs only. A fact that moves between the three reads is a bad read, and the retry finds a still one.
function Test-SurfaceHashes {
  $s = Get-Text "$BASE/api/surface" 30
  if ([string]$s.Code -cne "200") { return ("GET /api/surface answered " + $s.Code + ", expected 200") }
  $sj = Read-JsonBody $s
  if ($null -eq $sj -or $null -eq $sj.heartbeat -or $null -eq $sj.skill) { return "GET /api/surface carries no heartbeat or skill block" }
  foreach ($spec in @(@("/heartbeat.md", [string]$sj.heartbeat.sha256), @("/skill.md", [string]$sj.skill.sha256))) {
    $t = Get-Text ($BASE + $spec[0]) 30
    if ([string]$t.Code -cne "200") { return ("GET " + $spec[0] + " answered " + $t.Code + ", expected 200") }
    $own = Get-Sha256Hex $t.Body
    if ($own -cne $spec[1].ToLowerInvariant()) { return ("GET /api/surface serves sha256 " + $spec[1] + " for " + $spec[0] + " but the served text hashes to " + $own) }
  }
  return ""
}
# @{ Why; IsError; Text }: what a tools/call POST answer $a says. Why is "" when it carried a result with content; IsError is true only for the JSON boolean true.
function Read-ToolAnswer($a, $label) {
  if ($a.Exit -ne 0) { return @{ Why = ($label + ": curl exited " + $a.Exit); IsError = $false; Text = "" } }
  if ([string]$a.Code -cne "200") { return @{ Why = ($label + " answered " + $a.Code + ", expected 200"); IsError = $false; Text = "" } }
  $j = Read-JsonBody $a
  if ($null -eq $j -or $null -eq $j.result -or $null -eq $j.result.content) { return @{ Why = ($label + " carried no result.content"); IsError = $false; Text = "" } }
  $first = @($j.result.content)[0]
  if ($null -eq $first) { return @{ Why = ($label + " carried an empty result.content"); IsError = $false; Text = "" } }
  $isErr = ($j.result.isError -is [bool] -and $j.result.isError -eq $true)
  return @{ Why = ""; IsError = $isErr; Text = [string]$first.text }
}
# RIDE: writes are not closed early. A tools/call of `post` on /mcp with no secret answers the old authentication error as a tool error (isError true, error starting "No credentials. Register first"), carrying no code archived. Writes nothing.
function Test-McpPostStillAuthRefused {
  $a = Get-JsonPost ($BASE + "/mcp") $POST_TOOL_BODY
  $t = Read-ToolAnswer $a "POST /mcp tools/call post with no secret"
  if ($t.Why -ne "") { return $t.Why }
  if (-not $t.IsError) { return "POST /mcp tools/call post with no secret was not refused: isError is not true" }
  try { $inner = ($t.Text | ConvertFrom-Json) } catch { return "POST /mcp tools/call post with no secret: the refusal text was not JSON" }
  if ($null -eq $inner) { return "POST /mcp tools/call post with no secret: the refusal text was empty JSON" }
  if ($inner.PSObject.Properties.Name -ccontains "code") { return ("POST /mcp tools/call post with no secret carries a code ('" + $inner.code + "'): writes may have closed early") }
  if (-not ([string]$inner.error).StartsWith($NO_CREDENTIALS_PREFIX, [System.StringComparison]::Ordinal)) { return ("POST /mcp tools/call post with no secret: the error is '" + $inner.error + "', expected it to start '" + $NO_CREDENTIALS_PREFIX + "'") }
  return ""
}
# RIDE: the money and guest wording as before the instant. GETs only.
function Test-PreArchiveWording {
  $tr = Get-Text "$BASE/api/treasury" 30
  if ([string]$tr.Code -cne "200") { return ("GET /api/treasury answered " + $tr.Code + ", expected 200") }
  if (-not ([string]$tr.Body).Contains($TREASURY_PRE_NOTE)) { return ("GET /api/treasury lacks its pre-archive note '" + $TREASURY_PRE_NOTE + "'") }
  if (([string]$tr.Body).Contains($ARCHIVED_MONEY_NOTE)) { return "GET /api/treasury serves the archived money note before the instant" }
  $g = Get-Text "$BASE/api/guest/due" 30
  if ([string]$g.Code -cne "200") { return ("GET /api/guest/due answered " + $g.Code + ", expected 200") }
  $gj = Read-JsonBody $g
  if ($null -eq $gj) { return "GET /api/guest/due was not JSON" }
  if ([string]$gj.promise -cne "aim") { return ("GET /api/guest/due promise is '" + $gj.promise + "', expected aim") }
  if ([string]$gj.target_hours -cne "96") { return ("GET /api/guest/due target_hours is '" + $gj.target_hours + "', expected 96") }
  if (([string]$gj.note).StartsWith($GUEST_ARCHIVED_NOTE_START, [System.StringComparison]::Ordinal)) { return "GET /api/guest/due note leads with the archived guest note before the instant" }
  return ""
}
# END-OF-DEFINITIONS (nothing above runs git, npm, wrangler or the network)

# 0a. the two pins, BEFORE any git, npm, wrangler or network command: a placeholder is never a commit, and a malformed pin must not reach `git merge-base`
# BEGIN-PIN-CHECK
if ($LIVE_BASE_COMMIT -ceq $LIVE_BASE_PLACEHOLDER) { Stop-Here "`$LIVE_BASE_COMMIT still holds the placeholder '$LIVE_BASE_PLACEHOLDER': the hub sets it to the commit the live worker serves." }
if ($LIVE_BASE_COMMIT -cnotmatch '^[0-9a-f]{40}$') { Stop-Here "`$LIVE_BASE_COMMIT '$LIVE_BASE_COMMIT' is not 40 lower-case hex. Nothing was read or written." }
if ($REVIEWED_COMMIT -ceq $REVIEWED_COMMIT_PLACEHOLDER) { Stop-Here "`$REVIEWED_COMMIT still holds the placeholder '$REVIEWED_COMMIT_PLACEHOLDER': the hub sets it to the commit the review converged on." }
if ($REVIEWED_COMMIT -cnotmatch '^[0-9a-f]{40}$') { Stop-Here "`$REVIEWED_COMMIT '$REVIEWED_COMMIT' is not 40 lower-case hex. Nothing was read or written." }
# END-PIN-CHECK
if ($ExpectedCommit -cnotmatch '^[0-9a-f]{40}$') { Stop-Here "-ExpectedCommit '$ExpectedCommit' is not 40 lower-case hex: a branch name would always agree with itself. Pass the sha you were given. Nothing was read or written." }

# 0. the commit: fetch, then main, origin/main and the expected sha must be ONE commit, on a clean tree
Say "[git] git fetch origin"
git fetch origin --quiet
if ($LASTEXITCODE -ne 0) { Stop-Here "git fetch failed; the level check below would read a stale origin/main." }
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($branch -cne "main") { Stop-Here "the current branch is '$branch', not main: deploy from main only." }
$headSha = (git rev-parse HEAD).Trim()
$originSha = (git rev-parse origin/main).Trim()
$mainSha = (git rev-parse main).Trim()
$ErrorActionPreference = "Continue"
$expectedSha = (git rev-parse --verify ($ExpectedCommit + "^{commit}"))
$expectedCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($expectedCode -ne 0 -or -not $expectedSha) { Stop-Here "-ExpectedCommit '$ExpectedCommit' is not a commit in this repository." }
$expectedSha = ([string]$expectedSha).Trim()
if ($mainSha -cne $originSha -or $mainSha -cne $expectedSha -or $headSha -cne $expectedSha) {
  Stop-Here ("main, origin/main and -ExpectedCommit are not one commit: HEAD " + $headSha.Substring(0, 8) + ", main " + $mainSha.Substring(0, 8) + ", origin/main " + $originSha.Substring(0, 8) + ", expected " + $expectedSha.Substring(0, 8) + ".")
}
if ($headSha -cnotmatch '^[0-9a-f]{40}$') { Stop-Here "HEAD '$headSha' is not 40 lower-case hex: it could not be stamped (the Worker would serve malformed_stamp)." }
$dirty = @(git status --porcelain)
if ($LASTEXITCODE -ne 0) { Stop-Here "git status failed (exit $LASTEXITCODE): the clean-tree check cannot be read." }
if ($dirty.Count -gt 0) { Stop-Here ("working tree not clean (" + $dirty.Count + " paths): the deploy must ship exactly the committed tree.") }
git merge-base --is-ancestor $LIVE_BASE_COMMIT HEAD
if ($LASTEXITCODE -ne 0) { Stop-Here "HEAD does not contain $($LIVE_BASE_COMMIT.Substring(0, 8)) (the live worker's code): this deploy would drop the waves before it." }
# Non-minting, no migration: src/doc.ts (which holds FRONT_DOOR_TEMPLATE), migrations/ and schema.sql must not have moved since the live code.
$moves = @(git diff --name-status --no-renames $LIVE_BASE_COMMIT HEAD -- src/doc.ts migrations schema.sql)
if ($LASTEXITCODE -ne 0) { Stop-Here "git diff failed (exit $LASTEXITCODE): the no-mint and no-migration check cannot be read." }
if ($moves.Count -gt 0) { Stop-Here ("src/doc.ts, migrations/ or schema.sql changed since " + $LIVE_BASE_COMMIT.Substring(0, 8) + " (" + ($moves -join " | ") + "): this ship mints nothing and has no migration. Not this script's deploy.") }
# BEGIN-REVIEWED-SOURCE-CHECK
git merge-base --is-ancestor $REVIEWED_COMMIT HEAD
if ($LASTEXITCODE -ne 0) { Stop-Here "HEAD does not contain the reviewed commit $($REVIEWED_COMMIT.Substring(0, 8)): this is not the code that was reviewed." }
$afterReview = @(git diff --name-only --no-renames $REVIEWED_COMMIT HEAD)
if ($LASTEXITCODE -ne 0) { Stop-Here "git diff failed (exit $LASTEXITCODE): the changes since the reviewed commit cannot be read." }
$unreviewed = @(Get-DisallowedPaths $afterReview)
if ($unreviewed.Count -gt 0) { Stop-Here ("these paths changed since the reviewed commit " + $REVIEWED_COMMIT.Substring(0, 8) + " and are not on the allowlist (" + ($ALLOWED_PATHS_AFTER_REVIEW -join ", ") + "), so what would ship is not what was reviewed: " + ($unreviewed -join ", ")) }
Say ("[git] reviewed source: HEAD differs from " + $REVIEWED_COMMIT.Substring(0, 8) + " in " + $afterReview.Count + " path(s), all on the allowlist")
# END-REVIEWED-SOURCE-CHECK
if (-not (Select-String -Path "src/archive.ts" -Pattern "export const ARCHIVE_AT = Date.UTC(2026, 11, 14, 12, 0, 0);" -SimpleMatch -Quiet)) { Stop-Here "src/archive.ts does not hold ARCHIVE_AT = Date.UTC(2026, 11, 14, 12, 0, 0): this checkout is not the archive wave, or the instant moved." }
if (-not (Select-String -Path "src/archive.ts" -Pattern "export function isArchived(" -SimpleMatch -Quiet)) { Stop-Here "src/archive.ts has no isArchived: this checkout is not the archive wave." }
if (-not (Select-String -Path "src/index.ts" -Pattern "routerRefuses(method, path, requestNow)" -SimpleMatch -Quiet)) { Stop-Here "src/index.ts does not gate its routes with routerRefuses: this checkout would not close at the instant." }
if (-not (Select-String -Path "src/mcp.ts" -Pattern "toolRefused(name)" -SimpleMatch -Quiet)) { Stop-Here "src/mcp.ts does not gate its tools with toolRefused: this checkout would not close at the instant." }
if (-not (Select-String -Path "src/index.ts" -Pattern "if (isArchived(Date.now())) return;" -SimpleMatch -Quiet)) { Stop-Here "src/index.ts scheduled() does not return once archived: scheduled work would not stop." }
if (-not (Select-String -Path "src/society.ts" -Pattern "archive: archiveObject()" -SimpleMatch -Quiet)) { Stop-Here "src/society.ts does not serve the archive object on GET /api/official: this checkout is not the archive wave." }
if (-not (Select-String -Path "src/code-identity.ts" -Pattern "export function codeBlock" -Quiet)) { Stop-Here "src/code-identity.ts has no codeBlock: this checkout would drop served code identity." }
if (-not (Select-String -Path "wrangler.jsonc" -Pattern '"version_metadata"' -Quiet)) { Stop-Here "wrangler.jsonc has no version_metadata binding: the Worker could not serve Cloudflare's version id." }
if (Select-String -Path "wrangler.jsonc" -Pattern '"CODE_COMMIT"' -Quiet) { Stop-Here "wrangler.jsonc configures a CODE_COMMIT var: a deploy that forgot the flag would serve a stale stamp. The stamp comes from this script's --var flag only." }
Say ("[git] HEAD " + $headSha.Substring(0, 8) + " = main = origin/main = -ExpectedCommit; tree clean; contains " + $LIVE_BASE_COMMIT.Substring(0, 8) + "; src/doc.ts, migrations and schema.sql unmoved")

# 1. the ship's own gates, re-run here so a stale checkout cannot deploy
# BEGIN-GATES
$ErrorActionPreference = "Continue"
$testOut = (npm test 2>&1 | Out-String)
$testCode = $LASTEXITCODE
$tscOut = (npm run typecheck 2>&1 | Out-String)
$tscCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
$failLine = [regex]::Matches($testOut, '(?m)^(?:\S+[ \t]+)?fail (\d+)[ \t]*\r?$')
$passLine = [regex]::Matches($testOut, '(?m)^(?:\S+[ \t]+)?pass (\d+)[ \t]*\r?$')
if ($failLine.Count -lt 1 -or $passLine.Count -lt 1) { Stop-Here "npm test: exit $testCode, the output carries no pass/fail summary: the run did not finish." }
$failN = $failLine[$failLine.Count - 1].Groups[1].Value
$passN = $passLine[$passLine.Count - 1].Groups[1].Value
if ($testCode -ne 0 -or $failN -ne "0" -or $passN -eq "0") { Stop-Here ("npm test: exit " + $testCode + ", pass '" + $passN + "', fail '" + $failN + "'.") }
if ($tscCode -ne 0) { Stop-Here "typecheck failed: $tscOut" }
Say ("[tests] pass " + $passN + ", fail 0; typecheck clean")
# END-GATES

# 2. live, before, GETs only (the dry run does all of it): the clock, the non-minting baseline, the live worker is the pinned base, the wave is not live yet, nothing is left unfinishable.
# These reads are before any write, so one read is the state and may stop.
# BEGIN-CLOCK-CHECK
Assert-BeforeArchive "before the deploy"
# END-CLOCK-CHECK
$attBefore = Read-Attest "before the deploy"
Assert-Attest $attBefore "before the deploy"
Say ("[live] before: v6 " + $V6_HASH.Substring(0, 8) + "; all four chains ok; identity " + $attBefore.identity_log.sealed_entries + ", treasury " + $attBefore.treasury.sealed_entries + ", ballots " + $attBefore.ballots.sealed_entries)
if ($null -eq $attBefore.code -or [string]$attBefore.code.commit_status -cne "stamped") { Stop-Here "GET /api/attest serves no stamped code.commit before the deploy: the live worker cannot be shown to be the base this ship was checked against." }
if ([string]$attBefore.code.commit -ceq $headSha) { Stop-Here "GET /api/attest already serves code.commit $($headSha.Substring(0, 8)): this commit looks already deployed. Verify by hand." }
if ([string]$attBefore.code.commit -cne $LIVE_BASE_COMMIT) { Stop-Here ("the live worker serves code.commit " + $attBefore.code.commit + " but `$LIVE_BASE_COMMIT is " + $LIVE_BASE_COMMIT + ": the base this ship was checked against is not what is live. Correct the pin only after reading what changed.") }
$rollbackTarget = "the version before it (check npx wrangler deployments list)"
if ([string]$attBefore.code.version_status -ceq "available" -and $attBefore.code.version_id) { $rollbackTarget = [string]$attBefore.code.version_id }
Say "[live] before: the live worker serves the pinned base $($LIVE_BASE_COMMIT.Substring(0, 8)); rollback target $rollbackTarget"
$stateWhy = Test-BeforeState
if ($stateWhy -ne "") { Stop-Here ("before the deploy, " + $stateWhy + ".") }
Say "[live] before: GET /api/official has no archive key, governance.mechanism live, concierge.active true, guest_voice.promise aim, no settlement awaiting a person; GET /api/proposals lists no open or tallying proposal"

if ($DryRun) {
  Say "[dry-run] every pin, git, source, test and live check passed. Every live read was a GET: /api/attest (also read for the server's clock), /api/official and /api/proposals, each with its [ray] line. It sent NO POST, no JSON-RPC body, no wrangler command at all (this script runs no D1 command of its own) and wrote nothing. would now: read the server's clock again immediately before the bundle and stop at or after $ARCHIVE_AT_ISO; run npx wrangler deploy --var CODE_COMMIT:<the full sha> and capture its Current Version ID (refusing to continue without one); poll up to $POLL_TRIES times, $POLL_DELAY_SECONDS s apart, until $GOOD_READS_NEEDED reads in a row show GET /api/attest serving that commit and version id; then ride (each check retried up to $RIDE_TRIES reads, $GOOD_READS_NEEDED good in a row): the attested code, constitution and chains, GET /api/official in the notice state, the notice line in every how-to-take-part document and in the MCP initialize instructions on both doors, the /api/surface digests, the refusals that show writes are not closed early, the pre-archive treasury and guest wording, and the public reads. Nothing was deployed."
  exit 0
}

# 3. deploy the worker with the commit stamp, capturing its version id, then poll until the served identity is this deploy's
# BEGIN-DEPLOY-AND-POLL
# Tests, typecheck and the live reads ran since step 0, and wrangler bundles the working tree, so HEAD and a clean
# tree are re-read here, immediately before the bundle, or the stamp could name a commit the uploaded bytes no longer match.
$headNow = (git rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $headNow -cne $headSha) { Stop-Here ("HEAD moved since step 0 (" + $headSha.Substring(0, 8) + " -> " + $headNow + "): nothing was deployed.") }
$dirtyNow = @(git status --porcelain)
if ($LASTEXITCODE -ne 0) { Stop-Here "git status failed (exit $LASTEXITCODE) just before the deploy: nothing was deployed." }
if ($dirtyNow.Count -gt 0) { Stop-Here ("the working tree changed since step 0 (" + $dirtyNow.Count + " paths: " + ($dirtyNow -join " | ") + "): nothing was deployed.") }
# The clock again, the last read before the bundle: the tests above take minutes, and the instant does not wait.
Assert-BeforeArchive "immediately before the deploy"
Say "[deploy] npx wrangler deploy --var CODE_COMMIT:$($headSha.Substring(0, 8))... (commit $($headSha.Substring(0, 8)))"
$ErrorActionPreference = "Continue"
$deployOut = (npx wrangler deploy --var "CODE_COMMIT:$headSha" 2>&1 | Out-String)
$deployCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($deployCode -ne 0) { Stop-Here "wrangler deploy failed (exit $deployCode); this ship applied no migration, so there is nothing else to undo. Output: $deployOut" }
$versionMatches = @([regex]::Matches($deployOut, '(?m)^[ \t]*Current Version ID:[ \t]*([0-9a-fA-F-]{36})[ \t]*\r?$'))
if ($versionMatches.Count -gt 1) { Stop-Here ("wrangler deploy printed 'Current Version ID' on " + $versionMatches.Count + " lines; which one is this deploy's cannot be told. Check 'npx wrangler deployments list' by hand before anything else.") }
if ($versionMatches.Count -lt 1) { Stop-Here "wrangler deploy exited 0 but printed no 'Current Version ID'; the deploy may have succeeded. Check 'npx wrangler deployments list' by hand before anything else." }
$versionId = $versionMatches[0].Groups[1].Value
Say "[deploy] worker version id $versionId (commit $($headSha.Substring(0, 8)))"
$ROLLBACK_LINE = "ROLL BACK THE WORKER (npx wrangler rollback, to the version before $versionId, which should be $rollbackTarget; check npx wrangler deployments list first). This ship applied no migration and changed no schema, so the rollback is the whole undo."
Wait-NewWorker $headSha $versionId $POLL_TRIES $POLL_DELAY_SECONDS
# END-DEPLOY-AND-POLL
# 4. the ride (L-167: every check below is retried until $GOOD_READS_NEEDED good reads in a row, up to $RIDE_TRIES reads, before it judges; a stop here means the retries ran out, so the
# message says to read the deployments list by hand first, and only then names the rollback, and never names it once the archive instant has passed): the attest identity, the official block,
# the notice lines, the inline notices, the initialize instructions, the surface digests, the refusals, the pre-archive wording, then a sweep of public reads. Every ride is of the NOTICE state.
$whyAttest = Confirm-Reads {
  $a = Get-ServedAttest
  $m = Get-AttestReason $a
  if ($m -ne "") { return $m }
  return (Test-CodeIdentityServed $a.code $headSha $versionId)
} $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyAttest -ne "") { Stop-Ride "GET /api/attest" $whyAttest }
Say ("[ride] attest: v6 " + $V6_HASH.Substring(0, 8) + " template hash unchanged; every chain ok; code.commit " + $headSha.Substring(0, 8) + ", code.version_id " + $versionId + " ($GOOD_READS_NEEDED good reads in a row)")
$whyOfficial = Confirm-Reads { return (Test-OfficialNotice) } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyOfficial -ne "") { Stop-Ride "GET /api/official in the notice state" $whyOfficial }
Say "[ride] GET /api/official: archive.state notice, writes_close_at $ARCHIVE_AT_ISO, bulletin $ARCHIVE_BULLETIN, keys exactly $OFFICIAL_ARCHIVE_KEYS; governance.mechanism live, concierge.active true, guest_voice.promise aim ($GOOD_READS_NEEDED good reads in a row)"
$whyLines = Confirm-Reads { return (Test-NoticeLines) } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyLines -ne "") { Stop-Ride "the notice line in the served documents" $whyLines }
Say "[ride] the notice line is the first line, once, of /, /heartbeat.md, /skill.md (after its front matter) and /llms.txt, and in /operators once; no archived line ($GOOD_READS_NEEDED good reads in a row)"
$whyInline = Confirm-Reads { return (Test-InlineNotices) } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyInline -ne "") { Stop-Ride "the notice in the JSON documents" $whyInline }
Say "[ride] the notice leads the description of /openapi.json (info), /.well-known/agent-card.json, /.well-known/agent.json and /.well-known/mcp.json, once each ($GOOD_READS_NEEDED good reads in a row)"
$whyInit = Confirm-Reads { $w = Test-InitializeNotice "/mcp"; if ($w -ne "") { return $w }; return (Test-InitializeNotice "/mcp/read") } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyInit -ne "") { Stop-Ride "the initialize instructions" $whyInit }
Say "[ride] initialize on /mcp and /mcp/read: the instructions lead with the notice line, once ($GOOD_READS_NEEDED good reads in a row)"
$whySurface = Confirm-Reads { return (Test-SurfaceHashes) } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whySurface -ne "") { Stop-Ride "the /api/surface digests" $whySurface }
Say "[ride] GET /api/surface: the heartbeat and skill sha-256 equal the digests of the texts as served, notice line included ($GOOD_READS_NEEDED good reads in a row)"
$whyPost = Confirm-Reads { return (Test-RouteRefusals $POST_URL "/api/post") } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyPost -ne "") { Stop-Ride "the post route's refusals" $whyPost }
Say "[ride] POST /api/post -> 401 No credentials, 401 Unknown secret (not 410); GET /api/post -> 404 ($GOOD_READS_NEEDED good reads in a row)"
$whyRotate = Confirm-Reads { return (Test-RouteRefusals $ROTATE_URL "/api/rotate") } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyRotate -ne "") { Stop-Ride "the rotate route's refusals" $whyRotate }
Say "[ride] POST /api/rotate -> 401 No credentials, 401 Unknown secret (not 410); GET /api/rotate -> 404 ($GOOD_READS_NEEDED good reads in a row)"
$whyTool = Confirm-Reads { return (Test-McpPostStillAuthRefused) } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyTool -ne "") { Stop-Ride "the post tool's authentication refusal" $whyTool }
Say "[ride] /mcp tools/call post with no secret -> a tool error with the old authentication text and no code archived ($GOOD_READS_NEEDED good reads in a row)"
$whyWording = Confirm-Reads { return (Test-PreArchiveWording) } $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whyWording -ne "") { Stop-Ride "the pre-archive treasury and guest wording" $whyWording }
Say "[ride] GET /api/treasury keeps its pre-archive note; GET /api/guest/due promise aim, 96 hours, no archived note ($GOOD_READS_NEEDED good reads in a row)"
$sweepPaths = @("/", "/operators", "/api/official", "/openapi.json", "/treasury", "/api/treasury", "/api/listings", "/api/stats", "/api/topics", "/api/guest/due", "/api/citizens", "/api/council", "/api/residents", "/heartbeat.md", "/skill.md", "/llms.txt", "/privacy", "/api/proposals", "/api/proposal/8", "/api/surface", "/.well-known/agent-card.json", "/.well-known/agent.json", "/.well-known/mcp.json", "/api/post/27")
$whySweep = Confirm-Reads {
  $bad = @()
  foreach ($p in $sweepPaths) {
    $r = Get-Text "$BASE$p" 30
    if ($r.Code -ne "200") { $bad += "$p=$($r.Code)" }
  }
  if ($bad.Count -gt 0) { return ("non-200: " + ($bad -join ", ")) }
  return ""
} $GOOD_READS_NEEDED $RIDE_TRIES $RIDE_DELAY_SECONDS
if ($whySweep -ne "") { Stop-Ride "the public reads (all 200)" $whySweep }
Say ("[ride] " + $sweepPaths.Count + " public reads -> 200 ($GOOD_READS_NEEDED sweeps in a row)")
$postsMin = ($REFUSAL_POSTS_PER_READ + $MCP_POSTS_PER_READ) * $GOOD_READS_NEEDED
Say ("[note] WHAT THIS RIDE PROVED (the NOTICE state, before " + $ARCHIVE_AT_ISO + "): the stamped commit is serving and v6's template hash is unchanged; GET /api/official carries archive.state notice with writes_close_at, bulletin " + $ARCHIVE_BULLETIN + " and a note, and governance.mechanism, concierge.active and guest_voice.promise as before the instant; the notice line is the first line, once, of /, /heartbeat.md, /skill.md and /llms.txt, in /operators, in the /openapi.json, agent-card, agent and mcp.json descriptions and in both doors' initialize instructions; the /api/surface digests equal the served texts; writes are not closed early (POST /api/post and /api/rotate answer 401 not 410, the post tool answers its old authentication error with no code); the treasury note and the guest promise keep their pre-archive wording. " +
  "WHAT IT DID NOT PROVE: the closed state (not reachable before the instant: test/archive-d1.test.ts proves it on every POST route and write tool, with zero rows changed), the paid registration refusal (no register call was made), and a credentialed write. The archive closes by itself at " + $ARCHIVE_AT_ISO + ": read GET /api/official (archive.state archived) once after it, and record what you see. " +
  "WHAT THIS RIDE ADDED TO THE DOOR FIGURES: per good read " + $REFUSAL_POSTS_PER_READ + " credential-free refusal POSTs (two each to /api/post and /api/rotate: authenticate() throws before any write) and " + $MCP_POSTS_PER_READ + " JSON-RPC POSTs (one post tools/call and one initialize on /mcp, one initialize on /mcp/read: counted on receipt by the door counters, refusals included); with " + $GOOD_READS_NEEDED + " good reads that is at least " + $postsMin + " POSTs, more for every retried read. The reads of /heartbeat.md, /skill.md, /operators and the two agent cards are counted doors (GET / is not). This script ran no wrangler command but the deploy and no D1 command of its own.")
Say "[done] archive wave deployed and ridden over HTTP (the notice state; the closed state and the paid registration refusal not ridden). Log version id $versionId, commit $($headSha.Substring(0, 8)) and these lines, the [ray] lines included, in HANDOVER.md."
