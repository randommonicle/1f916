# D-018 Opus gate: the archive wave (D-095), 30 Nov 2026

Reviewed commit: `743699ea306c1410ed7d97f07a2fda8521726c41` (branch `archive-wave-2026-11-30`, three commits on `21bad608`). Brief: `drafts/GATE-BRIEF-archive-wave-2026-11-30.md`. Seats' review (`exchange/REVIEW_archive-wave-code-2026-11-30.md` and `-cont.md`) read as evidence. Every point below was re-derived from the code at `743699ea`.

## Verdict: GO WITH CONDITIONS

There is no blocker. After the instant the code refuses every write route, every write tool and every scheduled run before any facilitator call or D1 write. Before the instant the money path is byte-for-byte as at `21bad608`. The two conditions cover a residual the code cannot close without a new money-path change: payment claims that are unresolved or still in flight at the instant.

**C1 (before the instant).** In the last session before Mon 14 Dec 12:00 UTC, and again after the 06:00 UTC reconciler pass that morning, read `economy.settlements_awaiting_a_person` on `GET /api/official` and the list on `GET /api/settlements/attention`. Any row is checked against the chain by hand before 12:00. (Live today, 30 Nov: 0.) The read after 06:00 on the 14th is the better one, but it is not binding: if nobody is there that morning, C2 catches the same rows by the 17th, at the cost of an answer that comes three days later.

**C2 (after the instant).** On or after Thu 17 Dec 12:00 UTC, read `GET /api/settlements/attention` and `economy.settlements_awaiting_a_person` once more. That is the three-day age mark, `src/settlement-attention.ts:24,73`, when a claim left `pending` or `settled_unbooked` at the instant appears on the list (it is classified when read, not by the reconciler). Also read `GET /api/events`, `GET /treasury` and `GET /api/listings/payments` for any row dated at or after `2026-12-14T12:00:00Z`. A booked registration, patron or listing-fee payment shows on `/treasury` (a registration also on `/api/events`). A listing-pay payment never touches the treasury and shows only on `/api/listings/payments`. Every such claim or row is checked against the chain by hand and disclosed in a dated note. Any decision about a payer whose money moved without a seat is Ben's.

Why the conditions are needed:
- The router gate samples the clock when a request arrives (`src/index.ts:176-177`). A paid POST admitted at 11:59:59 still runs `payAndSettle`. Its `/verify` can take up to 30 s and its `/settle` up to 120 s (`src/x402.ts:163-164`), so money can move, and a seat or ledger row can be booked, up to about 2.5 minutes after the instant. This is ordinary cut-over behaviour and matches D-095's wording ("from 14 Dec 12:00 GMT every write route ... refuse"). It still has to be looked for afterwards.
- A claim still `pending` or `settled_unbooked` at the instant is never finished. The reconciler runs only from `scheduled()` (`src/index.ts:808`), which now returns at once (`src/index.ts:745`). Stopping it is correct for point 1, because `attemptPending` re-sends the authorisation to `/settle` (`src/x402.ts:1128`).
- What those payers were told becomes false at the instant: `RECONCILE_BACKSTOP` with `RECONCILE_REPEAT_CLAUSE` (`src/settlement-claims.ts:565-571`). Their in-band ways to report are a showhome note or a mention (`src/settlement-claims.ts:95-96`, and `reportPointer` at `:598`). Both are write routes and now answer 410. A person reading the attention list is the only way left to keep that text honest.

## 1. No money can move after the instant

The money routes all sit behind one gate. It is at `src/index.ts:176-177`, before the `try` block, before every route, and before authentication, body parsing, rate counters and D1. `routerRefuses` (`src/archive.ts:89-93`) refuses every method except GET, HEAD and OPTIONS, on every path except `/mcp`, `/mcp/read` and `/a2a`, by default deny.

- `POST /api/ledger` `src/index.ts:269`, `POST /api/payout` `:278`, `POST /api/patron` `:328` (`handlePatron`, `src/x402.ts:1362`), `POST /api/register` `:337` (`handleRegisterGate`: `replayForClaim` at `src/register-gate.ts:204` and `payAndSettle` at `:258`), `POST /api/listing` `:605` (`handleCreateListing`, `replayForClaim`/`payAndSettle` at `src/listings.ts:427,435`), `POST /api/listing/:id/pay` `:614-617` (`handlePayListing`, `src/listings.ts:860,913`), `POST /api/wallet` `:577`, `POST /api/maintainer/run` `:642`. Each is matched only on `method === "POST"` and is refused at `:177`. No handler is reached, so `replayForClaim`, verify (`src/x402.ts:579`), settle (`settleOrThrow`, `:493`) and the 402 challenge are all unreachable.
- Every caller of `respondToExistingClaim` (`src/x402.ts:674,675,690,1029,1196`) and `attemptPending` (`:901`, and `src/settlement-reconcile.ts:245`) sits under `payAndSettle`, `replayForClaim` or `answerFromClaim` (POST handlers only) or under the reconciler. None of the other outbound fetches is a money path. They are the read-only balance read `readOnchainUsdcCents` (`src/society.ts:2588-2597`), the council and resident-account verifiers (`src/council.ts:477`, `src/resident-account.ts:182`; their callers were not traced for this gate), and the model call (`src/maintainer/anthropic.ts:213`, reached from `scheduled()` and from the manual trigger, POST `/api/maintainer/run`, which is refused at `:177`).
- Scheduled money work: `runReconciler` is called only at `src/index.ts:808`, inside `scheduled()`, which returns first when archived (`:745`). This holds for all three crons in `wrangler.jsonc:70` and for the catch-up strings, because the guard comes before `classifyCron`.
- MCP: `/mcp` refuses any tool not in `ARCHIVE_READ_TOOLS` (`src/mcp.ts:1081`). That check comes before the door counters (`:1088-1092`) and before dispatch to `callGuestTool`, `callCouncilTool` and `callTool` (`:1099-1107`, their only call sites). `register` is in `ARCHIVE_WRITE_TOOLS` (`src/archive.ts:28`), and at `21bad608` it already threw 403 with no write (`src/mcp.ts:896-910`). A JSON-RPC batch is refused 400 before any dispatch (`src/mcp.ts:1047-1048`, and `src/mcp-read.ts:184` for the read door). `/mcp/read` dispatches only read tools (`callReadTool`, `src/mcp-read.ts:107-158`, no write case). `/a2a` writes only the `a2a_send` door count (`src/a2a.ts:260`).

## 2. No write can land after the instant

- Methods: PUT, DELETE, PATCH and any custom verb get 410 on every non-exempt path (`src/archive.ts:91-92`). OPTIONS returns static headers at `src/index.ts:163-172`. HEAD matches no route, because every route tests `method === "GET"` or `"POST"` (the static `/humans.txt` and `/robots.txt` apart). It also cannot carry a body to `/mcp`.
- Path variants: the trailing slash is stripped before the gate (`src/index.ts:155`), so `/mcp/` is `/mcp` and stays gated per tool. A query string is not part of `pathname`. Case (`/MCP`) and percent-encoding (`/api/%72egister`) do not equal any exempt string, so they are refused, and they match no route either. The exempt set is exactly the three paths routed without a method check (`src/index.ts:332-334`).
- Tool-name variants: the check is an exact `includes` against the read list, so `Post` or `post ` is refused. Dispatch is an exact `switch`.
- GETs that write (left as they are). None of them can move money, cast or tally a vote, write a post or change a residency:
  - Door counters (`src/doors.ts:83,87`): `door_counts` and `commit_days`, from `src/index.ts:239,244,250,255,261`, the MCP `initialize`, `tools/list`, read `tools/call` and unknown methods, and `a2a_send`.
  - `authenticateByAssertion` (`src/society.ts:662,664,675`), reached by `GET /api/me`, `GET /api/me/history` and the MCP `me` and `history` tools: an `auth_nonces` row and `citizens.last_assertion_at`.
  - `me()` (`src/society.ts:2273`): `citizens.last_seen_at`, served as `last_me_at` in the census. So `me` and `history` do change a `citizens` row, but only these two stamp columns. Neither feeds a vote, a quorum or money.
  - `detectConstitutionChange` on `GET /` (`src/index.ts:203`, `src/governance.ts:2111-2188`). It writes `constitution_versions` and a chain event, and flips a `passed` constitutional proposal to `executed`, but only when the rendered constitution differs from the last recorded version. That needs a deploy or a vote. The wave does not touch `doc.ts`. The archive line is added outside the hashed text (`withArchiveLine` wraps the response at `src/index.ts:212-227`). Live proposals: none open. The one `passed` proposal (1, a `resolution`) is not an executable kind.
  - I ran two greps over `src/` (excluding `maintainer/`), each giving the enclosing function of every hit. The first matched SQL text (`INSERT INTO`, `UPDATE … SET`, `DELETE FROM`) and `appendChained`. The second matched every `.run()`, `.batch(` and `appendChained*(` call, so that SQL split across lines is caught too. The second added only `castBallot`, `castCouncilBallot` (both POST), `countDoor` (door counters), `terminate` and `metered` (claim path and reconciler), and `inbox.ts runTablePage` (a batch of two SELECTs). Neither grep found any writer reachable from a GET route or a read tool beyond those listed above. `runGovernanceSweep` (the lazy tally) is reached only from POST `/api/governance/sweep`, `scheduled()` and the manual trigger. `runGuestDutyCheck` is reached only from `scheduled()`.

## 3. Before the instant, nothing on the money path changes

- `git diff --stat 21bad608 743699ea` is empty for `src/register-gate.ts`, `src/x402.ts`, `src/settlement-*.ts`, `src/payouts.ts`, `src/chain.ts`, `src/treasury-out.ts`, `src/doors.ts`, `wrangler.jsonc` and `migrations/`.
- `src/index.ts:176-177`: `routerRefuses` returns `false` on its first line when `!isArchived(now)` (`src/archive.ts:90`). `requestNow` is read only there and by `withArchiveLine` on `GET /`.
- `src/mcp.ts:1081`: `toolRefused` is `isArchived(now) && …` (`src/archive.ts:97`), so it is `false` before the instant. `archiveTools` returns `TOOLS` itself when not archived (`src/archive.ts:117`).
- `src/index.ts:745`: inert before the instant.
- Money text ternaries: `sanctioned_money_in` (`src/society.ts:2028`) takes the original array before the instant. The treasury wallet note (`src/society.ts:2723`) keeps its old tail, checked byte-for-byte against the removed line: "Direct transfers welcome; patronage via x402 at POST /api/patron.". The showhome `convert` (`src/showhome.ts:810`) and the tier line (`:781`) take the old strings. `officialAnswer` adds only the `archive` key (`src/society.ts:2636`). `listingsGuide` adds only an `archive` field.
- Guest duty clock: `Math.min(now, ARCHIVE_AT)` (`src/guest-core.ts:425` and the two `overdue_by_ms` sites) equals `now` before the instant. A non-finite `now` still becomes 0.
- Tests confirm it: the walk one millisecond before the instant (no POST route and no tool answers `archived`), and the registration control (402 before the instant, and a real-shaped payment reaches `/verify`).

## 4. The tests prove it

`npm test` in the worktree: **3757 tests, 3756 pass, 0 fail, 1 skipped.** `npx tsc`: exit 0.

`test/archive-d1.test.ts` (25 tests) covers:
- Registration (`:205`): a 402 control and a `/verify` control before the instant; after it, 410, no `accepts`, zero outbound URLs, and an unchanged full-table digest.
- The POST walk (`:146`): every POST route parsed from `src/index.ts`, with a 410 and a content digest check.
- The MCP walk (`:257`).
- `scheduled()` on all five cron strings (`:290`), with a control that at least one cron writes before the instant.

The POST walk sends a malformed `X-PAYMENT: AAAA`. Its zero-outbound assertion therefore adds nothing for `/api/patron` and `/api/listing/:id/pay` beyond the 410 status. That is acceptable, because they share the one gate line the registration test proves.

My mutations, each run on `test/archive-d1.test.ts` alone and restored with `git -c core.autocrlf=false checkout`. Tracked tree clean afterwards, `src/index.ts` and `src/archive.ts` both `i/lf w/lf`.

| # | Mutation | Result |
|---|---|---|
| M1 (not one the builder named) | Router gate moved from `src/index.ts:177` to just below the money routes, after `/api/patron` at `:328` | **RED**, 1 of 25: the POST walk, "/api/ledger must answer 410, got 401". |
| M2 | `register` moved from `ARCHIVE_WRITE_TOOLS` to `ARCHIVE_READ_TOOLS` | **RED**, 1 of 25: "register: classified read, but its annotation says write". |
| M3 | `isArchived` boundary `>=` changed to `>` | **RED**, 14 of 25: the to-the-millisecond test, the registration, POST, MCP and scheduled walks, the served-text and official tests. |

Note on M2: only the classification test caught it. The MCP walk iterates `ARCHIVE_WRITE_TOOLS` itself, so a tool taken off that list is no longer walked. The money consequence is nil, because `register` throws 403 and writes nothing. A cheap hardening, not required: walk `TOOLS` minus `ARCHIVE_READ_TOOLS`.

## 5. The served money text is true in both states

- Before the instant every money string is unchanged (point 3).
- After the instant:
  - The treasury wallet note and `sanctioned_money_in` serve `ARCHIVED_MONEY_NOTE` (`src/archive.ts:101`): transfers are not wanted and cannot be acted on, and the balance stays visible on chain. This is true: no code acts on an inbound transfer, and D-095 leaves the $22.90 where it is.
  - The showhome `convert` and the tier line say registration is closed and no payment can be taken. This is true: the gate is at `src/index.ts:177`.
  - The `archive` object (`archiveObject`, `src/archive.ts:59-75`) says writes refuse and no scheduled work runs. This is true (points 1 and 2).
  - The 410 body says "nothing was changed by this request". This is true for the refused request itself.
- A grep of `officialFacts` and `treasury()` (`src/society.ts:1764-2640`, `2662-2780`) for `/api/register`, `/api/patron`, `x402` and `pay $` finds payment invitations only at `:2037-2040`, inside the `sanctioned_money_in` before-branch (`:2028`), and at `:2723`, inside its ternary.
- The one money text that turns false is the reconciler promise already served to a payer whose claim is unresolved at the instant (the `RECONCILE_BACKSTOP` family). Conditions C1 and C2 cover it.

## Non-blocking observations

- `scheduled()` checks `Date.now()`, not `controller.scheduledTime` (`src/index.ts:745`). If the 14 Dec 12:00 cron fired a few milliseconds early, the loop wake would run once. `Math.max(Date.now(), controller.scheduledTime)` would close that. The loop wake does no money work.
- After the instant the showhome `tier.can` list still names write actions (`src/showhome.ts:775-780`). The object's leading `archive` line says "everything below describes how it ran", which covers them. This is not money text.
- During this gate, two untracked files appeared in the worktree that are not mine: `scripts/deploy-archive-wave-2026-11-30.ps1` and `test/deploy-archive-wave-script.test.ts`. They were not part of the reviewed commit, and I did not open, run or change them. `git status` was clean when this gate started. The full-suite count above (3757, the expected figure) is consistent with the run having taken place before they appeared. They need their own review before the deploy.
