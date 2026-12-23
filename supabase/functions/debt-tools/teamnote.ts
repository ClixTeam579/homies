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
 * standing order (it opens a request staff work from), or a ticket (open_request: a fault is worked in OXS, and
 * one about money pages Collections by itself since 23 Dec, isMoneyTicket below).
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
const ended = (s: string) => (/[.!?…]$/.test(s) ? s : s + ".");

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
  return (o.who ? o.who + ": " : "") + "בשיחת גבייה שלנו מיכאל אמר לו: " + ended(o.promise)
    + (o.said ? " מה הוא אמר בשיחה: " + ended(o.said) : "")
    + (o.owed ? ` נשארו לשלם ${o.owed} ש"ח.` : "");
}

// --- A ticket about money is Collections', in the chat, and never a call in OXS (23 Dec) -------------------------
//
// WHY. Homies, 23 Dec: "ראיתי שנפתחה קריאה באוקס בנושא זה, אני חושב שכדאי שקריאות שירות בנושא שירות כספים ייפתחו
// בצ'אט שיהיה מרוכז במקום אחד, ולא באוקס". On a Dialer call that morning a tenant asked what a special payment was
// for. Michael offered a request, filed it (255-1509-26), and it went into OXS beside the lifts and the leaks,
// while Collections, who answer such questions in the chat, heard nothing. The debt agent's tool had no word for a
// money matter, so it was called a complaint, and the rule of 21 Dec (PR #80) looked at the label only. Before
// that rule four payment tickets from WhatsApp had gone the same way, and one of them (6 Dec, 255-1477-26) paged
// nobody. The owner: "ok lets fix that and make sure this wont happen again i think this happened more than once".

/** The kinds a technician or a supplier is sent for. A fault stays one, whatever else its words mention. */
const FAULTS = new Set(["plumbing", "electrical", "lighting", "elevator", "cleaning", "gardening", "pest_control",
  "locksmith", "fire_safety", "maintenance"]);

// Words that are about money in themselves, with the letters Hebrew glues on in front (ו ש ה ב כ ל מ). Left out
// because they say something else as often: ועד הבית alone (a person), חיובית, חובה, רחוב, "משלמת על מים", an amount.
const MONEY = new RegExp(
  "(?<![א-ת])[ושהבכלמ]{0,4}(?:"
  + "תשלום|תשלומים|תשלומי|לשלם|שילם|שילמה|שילמו|שילמתי|שילמנו|שולם|שולמו|חיוב|חיובים|חויב|חויבה|חויבו|חויבתי|חויבנו"
  + "|חוב|חובות|גבי?יה|חשבונית|חשבוניות|קבלות|זיכוי|החזר|החזרים|אשראי|סליקה|סליקת|כספי|כספית|כספיים|כספיות|כספים"
  + "|הוראו?ת ה?קבע|העבר(?:ה|ות) בנקאיו?ת|דמי ה?(?:ניהול|ו?ועד|אחזקה|תחזוקה)|פרטי ה?חשבון|חשבון ה?בנק"
  + ")(?![א-ת])|(?<![א-ת])[וה]{0,2}קבלה(?![א-ת])");

/**
 * Whether a ticket is about money. `payment` says so. The ten fault types never are. A complaint, "other" or
 * nothing is read by its words, because that is where a money question lands when the agent has no better label.
 * Tried on 23 Dec on all 4,221 tickets on file: of ours it takes that day's ticket and no other complaint.
 */
export function isMoneyTicket(type: unknown, description: unknown): boolean {
  const t = String(type ?? "").trim();
  if (t === "payment") return true;
  if (FAULTS.has(t)) return false;
  return MONEY.test(String(description ?? ""));
}

const QUESTIONED = /הסבר|פירוט|פרוטוקול|קבלה|קבלות|חשבוני|אישור|זיכוי|החזר|לא מסכי|לא מכיר|לא מוכר|שילם|שילמ|שולמ|שולם|חויב|פעמיים|טעות|לברר|בירור|למה|מדוע|עבור מה|לא של(?:ו|ה|י)(?![א-ת])|דו["״]?ח(?:ות)?(?![א-ת])/;

/**
 * The hand-over's reason for it (scripts/n8n_handover.py, REASON): `billing` is a charge they question or a paper
 * they need, `payment` is someone who wants to pay or to arrange it.
 */
export function moneyNoteReason(description: string): "payment" | "billing" {
  return QUESTIONED.test(String(description ?? "")) ? "billing" : "payment";
}

/** The note's "what the tenant wants": the ticket's words, what is left to pay on a debt call, and the number. */
export function moneyNoteText(o: {
  who: string | null; description: string; reference: string; owed: number; debtCall: boolean;
}): string {
  const head = o.who ? o.who + ": " : "";
  const foot = (o.owed ? ` נשארו לשלם ${o.owed} ש"ח.` : "") + (o.debtCall ? " זה עלה בשיחת גבייה שלנו." : "")
    + (o.reference ? ` מספר הפנייה: ${o.reference}.` : "");
  // The note is cut at 500 characters: a long ticket is cut in its own words, never in the number under it.
  return head + clip(ended(String(o.description ?? "").trim()), 500 - head.length - foot.length) + foot;
}

const MONEY_REASONS = new Set(["payment", "billing", "bank_transfer"]);

/**
 * Whether Collections already has a money matter in this chat, so the ticket needs no note of its own: one noted
 * since the ticket was opened (the bot's own note comes 6 to 9 seconds after it), or one from the last 24 hours
 * still waiting for a person. `conv` is Chatwoot's conversation, with the stamp "Hand to a person" leaves on it.
 * One answered before the ticket does not count: whoever answered it has not seen this one.
 */
export function moneyTold(conv: any, openedAt: number, now: number): boolean {
  const ca = conv?.custom_attributes ?? {};
  const about = String(ca.handover_reasons || ca.handover_reason || "").split(",").map((r) => r.trim());
  if (!about.some((r) => MONEY_REASONS.has(r))) return false;
  const at = Date.parse(String(ca.handover_at ?? ""));
  if (!Number.isFinite(at)) return false;
  if (at >= openedAt - 60_000) return true;
  const labels = Array.isArray(conv?.labels) ? conv.labels : [];
  return now - at < 24 * 3600_000 && (labels.includes("הועבר-לנציג") || labels.includes("handover"));
}
