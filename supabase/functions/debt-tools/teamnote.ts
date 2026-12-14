// What a phone call tells the team, and whether the agent promised it (14 Dec 2026).
//
// Pure, no imports: scripts/check_team_note.test.ts runs it under Node.
//
// WHY. Yariv, on the Dialer's 14 Dec 11:13 UTC call: "בסוף כתוב שזה הועבר לצוות, איפה הבוט העביר את זה לצוות?
// למי? איפה?". Nowhere. Michael told the tenant someone from the team would get back to him and called no tool,
// and nothing read a debt call for that sentence: the end-of-call backstop ran for the incoming agent only. Even
// with the tool, a debt call paged Collections only for a bank transfer or another way to pay (19 Nov); every
// other hand-over (a flat that is not theirs, a language, a person asked for) reached call_outcomes and the Calls
// page, which nobody reads for this. That day three tenants were told someone would get back to them, and nobody
// was told. The owner: "ok go build it in the sandbox first". So every hand-over of the debt agent pages
// Collections, and so does the promise with no tool behind it.

// --- The sentence with no tool behind it ---------------------------------------------------------------------
// Moved here from index.ts on 14 Dec, unchanged: the incoming agent's backstop and now the debt agent's read it.
//
// The sentence with no tool behind it. Same shapes as the WhatsApp backstop
// (scripts/n8n_whatsapp_teamnote.py SAID), in phone forms: "I told / will
// pass this to the team" (a verb and a destination), the sentence the prompt
// teaches ("the team knows"), or a call-back promise. A conditional OFFER is
// excluded -- asking whether to tell the team is not telling it.
const SAID_TOLD = /(עדכנתי|אעדכן|הודעתי|אודיע|מסרתי|אמסור|למסור|רשמתי|ארשום|לרשום|לעדכן|להעביר|העברתי|העברנו|מעביר|מעבירה|מעבירים)/;
const SAID_TEAM = /(לצוות|את הצוות|למחלקה|לגבייה|להנהלה|לתפעול|לשירות|לנציג|לעמית|למשרד)/;
const SAID_KNOWS = /הצוות (כבר |כבר מ)?(יודע|מעודכן|קיבל)/;
const SAID_PROMISED = /((יחזרו|יחזור|נחזור|תחזור) (אליך|אלייך|אליכם)|(יצרו|ייצרו|ניצור|יצור|ייצור) (אתך|איתך|אתכם|איתכם) קשר)/;
const SAID_OFFER = /(שאעביר|האם להעביר|רוצים שנעביר|רוצים שאעביר|רוצה שאעביר|שאעדכן|האם לעדכן|רוצים שאעדכן|רוצה שאעדכן|שארשום|האם לרשום|רוצים שארשום|שאמסור|האם למסור|רוצים שאמסור|רוצה שאמסור)/;
export function saidTeamKnows(botText: string): boolean {
  const t = String(botText ?? "");
  if (SAID_OFFER.test(t)) return false;
  return (SAID_TOLD.test(t) && SAID_TEAM.test(t)) || SAID_KNOWS.test(t) || SAID_PROMISED.test(t);
}

// --- A debt call's hand-over, in the note's words --------------------------------------------------------------

/**
 * The reasons "Hand to a person" words for the team (scripts/n8n_handover.py, REASON). It prints any other
 * reason as its English code ("סיבה: language."), so a debt reason it does not know travels as the one of these
 * that says the same thing to the team. The call keeps its own reason in call_outcomes and on the Calls page.
 */
const HANDOVER_REASONS = new Set([
  "payment", "billing", "bank_transfer", "move", "contract", "quote", "emergency", "caller_request", "other",
  "not_understood",
]);

/** The reason a debt call's note carries: a flat that is not theirs is a charge they do not accept (billing). */
export function debtNoteReason(reason: string): string {
  if (reason === "ownership" || reason === "dispute") return "billing";
  if (reason === "hardship") return "payment";
  return HANDOVER_REASONS.has(reason) ? reason : "other";
}

/** What the tenant wants, per reason: the debt agent's tool takes no free text, so the note is written from the call. */
const WANTS: Record<string, (unit: string) => string> = {
  ownership: (unit) => (unit ? `אומר שדירה ${unit} לא שלו, או שלא נמסרה לו, ולכן החוב עליה לא שלו`
                             : "אומר שהדירה לא שלו, או שלא נמסרה לו, ולכן החוב עליה לא שלו"),
  language: () => "לא הצלחנו להבין אחד את השני בשפה, אז צריך לחזור אליו בשפה שלו",
  distress: () => "נשמע במצוקה בשיחה",
  not_understood: () => "הבוט לא הבין מה הוא רוצה",
  caller_request: () => "ביקש לדבר עם בן אדם",
  // No longer on the debt agent's list (15 Nov), kept so a stale assistant's hand-over still reads.
  hardship: () => "אומר שקשה לו לשלם עכשיו",
  dispute: () => "לא מסכים עם החוב",
};

/**
 * The note's "what the tenant wants" for a debt agent's hand-over: who was rung, what they want, what is left to
 * pay. A bank transfer and another way to pay keep 19 Nov's words exactly.
 */
export function debtNoteText(o: { reason: string; who: string | null; owed: number; unit: string }): string {
  const who = o.who ? o.who + ": " : "";
  if (o.reason === "bank_transfer" || o.reason === "payment") {
    return who
      + (o.reason === "bank_transfer" ? "לשלם בהעברה בנקאית" : "לשלם בדרך אחרת מכרטיס אשראי (למשל צ'קים או מזומן)")
      + (o.owed ? ` את ${o.owed} ש"ח שנשארו לשלם` : "") + ". זה עלה בשיחת גבייה שלנו.";
  }
  const wants = (WANTS[o.reason] ?? (() => "צריך מישהו מכם"))(String(o.unit ?? "").trim());
  return who + wants + "." + (o.owed ? ` נשארו לשלם ${o.owed} ש"ח.` : "") + " זה עלה בשיחת גבייה שלנו.";
}

// --- The promise with no tool behind it, on a debt call ---------------------------------------------------------

export type Spoken = { role?: unknown; message?: unknown };
export type ToolCall = { name?: unknown; arguments?: unknown };

/**
 * After these, a promise to get back to the tenant already has a person behind it: the hand-over itself, a
 * standing order (it opens a request staff work from), or a ticket (open_request, which OXS's people work).
 */
const ALREADY_HANDLED = new Set(["transfer_to_human", "notify_team", "request_standing_order", "open_request"]);

/**
 * The outcome the agent logged. Only `wrong_party` excuses the promise: it was said to someone the debt is not
 * owed by. `office_to_contact` does not: on its own (three times, the last on 26 Oct) it says the office is to
 * contact the tenant, which is the promise itself; with a standing order, ALREADY_HANDLED has it.
 */
function outcomeOf(args: unknown): string {
  let a: any = args;
  if (typeof a === "string") {
    try { a = JSON.parse(a); } catch { return ""; }
  }
  return String(a?.outcome ?? "");
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const tail = (s: string, n: number) => (s.length > n ? "…" + s.slice(s.length - n + 1).trimStart() : s);

/**
 * A spoken line's statements: a question asks, it does not promise. On 16 Nov a busy tenant got "אין בעיה. מתי
 * יהיה לך נוח שנחזור אליך?" and hung up; that is not someone from the team getting back to him (the replay of the
 * Dialer's calls, 14 Dec). A tag on a statement ("מישהו מהצוות יחזור אליך, בסדר?") still states it.
 */
function statements(line: string): string[] {
  return line.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    if (!s.endsWith("?")) return s;
    const i = s.lastIndexOf(",");
    return i > 0 && s.slice(i + 1).trim().split(/\s+/).length <= 2 ? s.slice(0, i) : "";
  }).filter(Boolean);
}

/**
 * Whether a debt call ended with Michael's word that the team would get back to the tenant and nothing behind
 * it. Returns his last such line and the tenant's last words, or null. Each spoken line is judged on its own,
 * as on the incoming line: joined, a verb in one turn and a destination in another would match; and within a
 * line, each statement (statements above).
 */
export function debtPromise(
  messages: Spoken[], toolCalls: ToolCall[], disposition: string,
): { promise: string; said: string } | null {
  const tools = Array.isArray(toolCalls) ? toolCalls : [];
  if (tools.some((t) => ALREADY_HANDLED.has(String(t?.name ?? "")))) return null;
  if (String(disposition ?? "").startsWith("transfer:")) return null;
  if (tools.some((t) => String(t?.name ?? "") === "log_call_outcome" && outcomeOf(t.arguments) === "wrong_party")) {
    return null;
  }
  const lines = Array.isArray(messages) ? messages : [];
  const bot = lines.filter((m) => (m?.role === "bot" || m?.role === "assistant") && m?.message)
    .map((m) => String(m.message).trim());
  const promise = [...bot].reverse().find((t) => statements(t).some((s) => saidTeamKnows(s)));
  if (!promise) return null;
  const said = lines.filter((m) => m?.role === "user" && m?.message)
    .map((m) => String(m.message).trim()).filter(Boolean).join(" / ");
  // 220 + 170: with a name, the frame and what is left to pay, the note stays under the 500 the note is cut at.
  return { promise: clip(promise, 220), said: tail(said, 170) };
}

/** The note's "what the tenant wants" for that promise: who was rung, Michael's words, theirs, what is left to pay. */
export function debtPromiseText(o: { who: string | null; promise: string; said: string; owed: number }): string {
  const end = (s: string) => (/[.!?…]$/.test(s) ? s : s + ".");
  return (o.who ? o.who + ": " : "") + "בשיחת גבייה שלנו מיכאל אמר לו: " + end(o.promise)
    + (o.said ? " מה הוא אמר בשיחה: " + end(o.said) : "")
    + (o.owed ? ` נשארו לשלם ${o.owed} ש"ח.` : "");
}
