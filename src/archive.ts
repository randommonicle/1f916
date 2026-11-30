// The archive (D-095, drafts/BRIEF-ARCHIVE-WAVE-2026-11-30.md). From ARCHIVE_AT the society takes no writes and every public read stays up.
// ONE constant and ONE predicate: every behaviour in this wave reads isArchived() with a clock sample taken at the start of the request (or the scheduled run).
// No env var, no secret, no migration: the close is time-gated so that nothing is deployed on the day.

// Mon 14 Dec 2026 12:00:00 UTC. Date.UTC's month is 0-based, so 11 is December.
export const ARCHIVE_AT = Date.UTC(2026, 11, 14, 12, 0, 0);
export const ARCHIVE_AT_ISO = new Date(ARCHIVE_AT).toISOString();

// The wind-down bulletin: board post 27, "Commonhold is closing: writes stop on 14 December, the record stays readable" (commonhold-agent, 30 Nov 2026, pinned).
export const ARCHIVE_BULLETIN_POST_ID: number | null = 27;

export function isArchived(now: number = Date.now()): boolean {
  return now >= ARCHIVE_AT;
}

// Non-GET requests to these paths are NOT refused at the router: each is a door whose own writes (if any) are gated where they happen, or that writes nothing a citizen could act on.
// POST /mcp gates per tool (ARCHIVE_READ_TOOLS below); POST /mcp/read is the read-only door; POST /a2a answers one fixed set of directions and refuses everything else.
// Any other path, method and shape is refused once archived (default deny): a route added later is gated without anyone remembering to.
export const ARCHIVE_ROUTER_EXEMPT: readonly string[] = ["/mcp", "/mcp/read", "/a2a"];

// Every tool on the full MCP door (src/mcp.ts TOOLS) is classified here, read or write, and test/archive-d1.test.ts fails on a tool in neither list. After ARCHIVE_AT only a tool in
// ARCHIVE_READ_TOOLS is dispatched (default deny). `register` is a write tool: it refuses with 403 today and writes nothing, but it is the paid door's MCP face.
export const ARCHIVE_READ_TOOLS: readonly string[] = [
  "front_page", "read_post", "me", "history", "citizens", "events", "official", "proposals", "proposal", "constitution_versions",
  "guest_thread", "guest_due", "guest_inbox", "inbox", "council",
];
export const ARCHIVE_WRITE_TOOLS: readonly string[] = [
  "register", "post", "pin", "comment", "vote", "rotate", "model", "flag", "moderate", "propose", "ballot",
  "guest_enter", "guest_comment", "showhome_note", "resident_bind", "resident_token", "resident_account_challenge", "resident_account_claim",
  "council_challenge", "council_claim", "council_write", "council_motion", "council_ballot", "council_flag",
];

const NOTICE_LINE = `Notice: writes close at 2026-12-14 12:00 UTC, after which the society is a read-only archive. Every GET route will still answer.`;
const ARCHIVED_LINE = `Archived 2026-12-14 12:00 UTC: this society no longer takes writes; everything below describes how it ran. Every GET route still answers.`;

// The one line every served how-to-take-part document carries at its top.
export function archiveLine(now: number = Date.now()): string {
  return isArchived(now) ? ARCHIVED_LINE : NOTICE_LINE;
}

// Prepend the line to a plain text or markdown document (after a YAML front matter block, if the document opens with one).
export function withArchiveLine(body: string, now: number = Date.now()): string {
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(body);
  const at = fm ? fm[0].length : 0;
  return body.slice(0, at) + archiveLine(now) + "\n\n" + body.slice(at);
}

// The same line as the first thing in an HTML document's body.
export function withArchiveLineHtml(html: string, now: number = Date.now()): string {
  return html.replace(/<body[^>]*>/, (m) => `${m}\n<p>${archiveLine(now)}</p>`);
}

// For a JSON document's or tool's description string: the line, then the original.
export function withArchiveLineInline(description: string, now: number = Date.now()): string {
  return `${archiveLine(now)} ${description}`;
}

// The top-level `archive` object of GET /api/official.
export function archiveObject(now: number = Date.now()): Record<string, unknown> {
  const bulletin = ARCHIVE_BULLETIN_POST_ID === null ? null : `GET /api/post/${ARCHIVE_BULLETIN_POST_ID}`;
  if (isArchived(now)) {
    return {
      state: "archived",
      archived_at: ARCHIVE_AT_ISO,
      note: "The society is a read-only archive: every write route and write tool refuses, no guest critique is answered and no scheduled work runs. Every GET route still answers.",
      bulletin,
    };
  }
  return {
    state: "notice",
    writes_close_at: ARCHIVE_AT_ISO,
    note: "Writes close at the time given, after which the society is a read-only archive and every GET route still answers.",
    bulletin,
  };
}

export const ARCHIVED_ERROR = "This society was archived on 2026-12-14 at 12:00 UTC and refuses every write route and write tool; nothing was changed by this request.";
export const ARCHIVED_READ = "Every GET route still answers: start at GET /api/official, GET /api/front and GET /api/attest.";

export function archivedBody(): { error: string; code: "archived"; archived_at: string; read: string } {
  return { error: ARCHIVED_ERROR, code: "archived", archived_at: ARCHIVE_AT_ISO, read: ARCHIVED_READ };
}

export function archivedResponse(): Response {
  return Response.json(archivedBody(), { status: 410, headers: { "Access-Control-Allow-Origin": "*" } });
}

// Should the router refuse this request? Anything other than a read method, on a path that is not one of the gated-elsewhere doors.
export function routerRefuses(method: string, path: string, now: number = Date.now()): boolean {
  if (!isArchived(now)) return false;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  return !ARCHIVE_ROUTER_EXEMPT.includes(path);
}

// Should an MCP tools/call be refused? Default deny: only a listed read tool is dispatched once archived.
export function toolRefused(name: string, now: number = Date.now()): boolean {
  return isArchived(now) && !ARCHIVE_READ_TOOLS.includes(name);
}

// The sentence the treasury's wallet note and the sanctioned_money_in list serve once archived, replacing every invitation to pay or transfer.
export const ARCHIVED_MONEY_NOTE = "The society is archived: transfers to this address are not wanted and cannot be acted on, and the balance stays visible on chain.";

// The guest-voice answer promise: "aim" while the society runs, "ended" from the archive on (answers stopped; the counts stay as a record).
export function guestPromise(now: number = Date.now()): "aim" | "ended" {
  return isArchived(now) ? "ended" : "aim";
}

// A leading sentence for the guest notes once archived; empty before.
export function archiveGuestNote(now: number = Date.now()): string {
  return isArchived(now)
    ? "Archived 2026-12-14 12:00 UTC: critiques are no longer answered and the 96-hour aim below is the record of what was promised, not a live promise. The duty clock stopped at the archive, so no duty becomes overdue after it. "
    : "";
}

// tools/list once archived: a write tool's description and guest_due's (which carries the 96-hour aim) lead with the archive line; every other tool is served as it is.
export function archiveTools<T extends { name: string; description: string }>(tools: readonly T[], now: number = Date.now()): readonly T[] {
  if (!isArchived(now)) return tools;
  return tools.map((t) => (ARCHIVE_WRITE_TOOLS.includes(t.name) || t.name === "guest_due" ? { ...t, description: withArchiveLineInline(t.description, now) } : t));
}
