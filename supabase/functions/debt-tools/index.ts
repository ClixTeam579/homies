// Homies — the eight tools of the outbound debt agent (feature 10).
//
// One function, eight tools, because they share one hard rule and it is easier
// to keep true in one file than in eight: the model does not get to say which
// debt it is collecting.
//
// Deploy:
//   supabase functions deploy debt-tools --no-verify-jwt
// Then set the secrets it reads:
//   supabase secrets set TOOL_SECRET=...           # 32+ random chars
//   N8N_VOICE_NOTE_URL / N8N_VOICE_NOTE_SECRET     # the voice team note (14 Sep);
//                                                  # unset = no note, one warn per call
//   OXS_KEY_DEBTS                                  # finance read-only key; get_payment_link
//                                                  # (17 Sep); unset = no link, the ticket route
//   CHATWOOT_API_TOKEN / CHATWOOT_BOT_TOKEN        # the debt call's WhatsApp delivery (20 Sep):
//                                                  # admin finds the contact, the bot posts
//   OPENROUTER_API_KEY                             # the one line above the link; unset = link alone
//   WHATSAPP_VIA / UCHAT_API_KEY                   # feature 21 (3 Nov): "uchat" sends the debt call's link
//                                                  # and the "done" notice through UChat; unset = Chatwoot
//   MEDIA_HOSTS_EXTRA                              # more hosts a photo may come from, comma-separated
//                                                  # prefixes; optional (UChat's own domain is built in)
// scripts/supabase_functions.py --apply pushes them from .env.
//
// --no-verify-jwt is deliberate. Vapi is not a Supabase user and cannot present
// a Supabase JWT. The shared secret in the X-Homies-Secret header is what
// stands in front of this instead. Unlike the Apps Script endpoint, an Edge
// Function can read request headers — so the secret does not have to travel in
// the query string where it lands in logs.
//
// THE RULE THIS FILE EXISTS TO ENFORCE
// The agent never supplies charge_id, resident_id, amount or period. Those come
// from the variableValues the campaign runner attached to the call, which the
// model can read but cannot change. A model that hallucinates an amount, or is
// talked into collecting a different debt, still writes the right row — because
// the row is not built from anything it said. This is the same principle as
// verify_identity being server-side: never the agent's own claim.
//
// ONE CALL, SEVERAL APARTMENTS (feature 14, 11 Aug)
// A call is now about a PERSON, not a charge: v_debt_call_queue_person hands the
// runner one row per resident carrying every apartment of theirs that owes. So
// `ctx.charges` is the list, and every write below runs over it.
//
// THE AGENT SELECTS; IT NEVER SUPPLIES. A tool that can act on one apartment
// takes an optional `unit` — the apartment the resident said out loud, which is
// a thing they told us and not an identifier a model could invent. `targets()`
// maps it to charge ids against the call's own list and refuses anything absent
// from it. So the rule above still holds exactly: the model can point at a debt
// already in front of it, and cannot reach one that is not.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// Who is calling and what a ticket still needs (feature 17, 22 Oct). Pure, so
// Node can test it: scripts/check_identity.test.ts.
import {
  callerOnFile, callNumberOf, flagOf, isProbeCall, payerFor, phoneOf, reporterLine, reporterNameOf,
  requiredChannels, ticketGate,
} from "./identity.ts";
// How long the caller waits for the debt call's payment link (10 Nov). Pure, so
// Node can test it: scripts/check_paylink.test.ts.
import {
  DELIVERY_WAITS_MS, EMAIL_ON_ITS_WAY, ON_ITS_WAY, claimOnce, emailMessage, freeTextAllowed, pollUntil,
  stopwatch, windowOpen, writeLine,
} from "./paylink.ts";
// Which agent answers a call on the 208 line (feature 18, 25 Oct). Pure, so
// Node can test it: scripts/check_route.test.ts.
import { callDirection, debtVariables, FEMININE_DICT, FIXED_DEFAULTS, isDialerCall, routeOf, voiceForGender } from "./route.ts";
// The dashboard's dialer (feature 23, 25 Nov): one tenant at a time to Omni's dialer. Pure, so
// Node can test it: scripts/check_dialer_queue.test.ts.
import {
  afterSend, externalIdFor, inCallingHours, LINE_208, lineOf, localOf, nextCallingStart, OMNI_CHECK_WAIT_MS,
  OMNI_RECHECK_MS, omniUp, pauseStep, TOKOMNI_INSERT, TOKOMNI_WAIT_MS,
} from "./dialer.ts";
import { sameNameAnyScript } from "./names.ts";
// 10 Dec: a corner building's second address is that building (Homies, chat 190). Pure:
// scripts/check_addresses.test.ts.
import { secondAddressIn, secondAddressNote, secondAddressText, type SecondAddress } from "./addresses.ts";
// OXS's own debt, into our charges (feature 24, 25 Nov). Pure, so Node can test it:
// scripts/check_oxs_debts.test.ts.
import {
  agrees, choosePayer, contactPayers, flatOf, gainsPhone, homeFlats, isMobile, itemsOf, looksWhole, openThisMonth,
  OXS_BASE, OXS_GAP_MS, RUN_BUDGET_MS, specialPayer, specialsMove, withContacts, type Flat, type Item, type Payer,
} from "./oxsdebts.ts";
// What a ticket gains after it opens, into its OXS call as notes (28 Nov). Pure, so
// Node can test it: scripts/check_oxs_notes.test.ts.
import {
  detailNote, missingParts, OXS_ID, photoFileName, photosNote, photosNoted, photosSent, photosToSend, ticketLink,
  type OurPhoto,
} from "./oxsnotes.ts";
// Feature 26 (6 Dec): a link to a PDF for the document template, for the chat shortcut. Tested by
// scripts/check_doclink.test.ts.
import { docLink, isDocLinkPath } from "./doclink.ts";
// Feature 27 (9 Dec): the dashboard's "Message" button, which opens a tenant's chat in Chatwoot. Tested by
// scripts/check_chatopen.test.ts.
import { chatOpen } from "./chatopen.ts";
// 14 Dec: what a phone call tells the team, and whether the agent promised it: the debt agent's hand-overs and
// its promise with no tool behind it page Collections. Tested by scripts/check_team_note.test.ts.
import {
  debtNoteReason, debtNoteText, debtPromise, debtPromiseText, isMoneyTicket, moneyNoteReason, moneyNoteText,
  moneyTold, saidTeamKnows,
} from "./teamnote.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const SECRET = Deno.env.get("TOOL_SECRET") ?? "";

/** One open charge on this call: an apartment, a month, a sum. */
type Charge = {
  charge_id: string;
  unit: string;
  period: string | null; // first of the month, e.g. 2026-07-01
  amount: number | null;
};

/** What the campaign runner attached to the call. Set once, never from the model. */
type CallContext = {
  callId: string;
  chargeId: string | null;
  residentId: string | null;
  amount: number | null;
  period: string | null; // first of the month, e.g. 2026-07-01
  cardLast4: string | null;
  building: string | null;
  unit: string | null;
  /**
   * The number the call came from, and the only thing about an inbound caller
   * we know before they say a word. Nobody asks for it and the agent never says
   * it aloud: it is on the call, so it goes on the row.
   */
  callerPhone: string | null;
  /**
   * Which assistant is on the call, from Vapi's Call resource. The team note
   * (14 Sep) fired for the inbound intake assistant only; the debt agent's
   * bank transfer pages Collections since 19 Nov, and every debt hand-over and
   * its promise with no tool behind it since 14 Dec (teamnote.ts).
   */
  assistantId: string | null;
  /** Every open charge this call covers. The whitelist. Never empty on a real call. */
  charges: Charge[];
};

/**
 * The charges array as it survives the trip through Vapi.
 *
 * variableValues are template substitutions, so anything that is not a string
 * arrives as one on some versions and as itself on others. Both are read rather
 * than picking one and being wrong on a version bump — the same reason
 * `context()` reads four places for variableValues.
 *
 * A malformed array is treated as no array at all, which falls back to the
 * single-charge shape below. Losing the split is survivable; throwing here
 * would take down every tool on the call.
 */
function parseCharges(raw: unknown): Charge[] {
  let v: any = raw;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  return v
    .map((c: any) => ({
      charge_id: String(c?.charge_id ?? c?.id ?? "").trim(),
      unit: String(c?.unit ?? "").trim(),
      period: c?.period ?? null,
      amount: Number.isFinite(Number(c?.amount)) ? Number(c.amount) : null,
    }))
    .filter((c) => c.charge_id);
}

/**
 * Vapi nests the call one or two levels deep depending on the event, and
 * variableValues can sit on the assistant or on the override. Read all the
 * places it is known to appear rather than picking one and being wrong on a
 * version bump.
 */
function context(message: any): CallContext {
  const call = message?.call ?? {};
  const v =
    call?.assistantOverrides?.variableValues ??
    message?.assistant?.variableValues ??
    call?.assistant?.variableValues ??
    {};

  const num = (x: unknown) => {
    const n = Number(x);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  // A person call carries `charges`. A single-charge call — WhatsApp, a stale
  // assistant, anything started before feature 14 — carries charge_id and the
  // loose amount/period/unit, and is folded into the same one-element list here
  // so every tool below has exactly one code path. There is no "does this call
  // have several apartments" branch anywhere in this file.
  const charges = parseCharges(v.charges);
  const chargeId = v.charge_id ?? null;
  if (!charges.length && chargeId) {
    charges.push({
      charge_id: String(chargeId),
      unit: String(v.unit ?? "").trim(),
      period: v.period ?? null,
      amount: num(v.amount),
    });
  }

  return {
    callId: call?.id ?? message?.callId ?? "",
    chargeId,
    residentId: v.resident_id ?? null,
    amount: num(v.amount),
    period: v.period ?? null,
    cardLast4: v.card_last4 ? String(v.card_last4) : null,
    building: v.building ?? null,
    unit: v.unit ?? null,
    // Vapi puts the far end on `customer.number` for a real phone call and
    // leaves it absent on a web call, which is correct in both cases: a browser
    // has no number. The demo sends one in variableValues so the path is
    // testable, and it is read LAST so a real call can never be overridden by a
    // variable — the one direction of precedence this file got wrong before.
    // `v.phone` last, and it is what CHAT sends. The WhatsApp tool body puts
    // the sender's number there (n8n_whatsapp.py TOOL_BODY) and the call id is
    // `wa:<number>`, so the number was always present — but nothing read it
    // here, and `reported_by_phone` on a ticket is `ctx.callerPhone`. Result:
    // every ticket ever opened on WhatsApp stored a null phone while the
    // interaction beside it stored the right one, and the dashboard's Caller
    // column was empty on the whole channel. Found 25 Aug, the hour complaints
    // became tickets — a complaint nobody can ring back is half a complaint.
    // 22 Oct (feature 17): callNumberOf() also reads the SIP URI, where Omni
    // puts an outside caller in local form that Vapi leaves out of
    // customer.number, and returns nothing for a Homies internal extension.
    callerPhone: phoneOf(callNumberOf(call)) ?? phoneOf(v.caller_phone) ?? phoneOf(v.phone),
    assistantId: String(call?.assistantId ?? message?.assistant?.id ?? "").trim() || null,
    charges,
  };
}

/**
 * Which charges a write lands on.
 *
 * No `unit` argument means the whole call, which is the common case and the one
 * the agent reaches by saying nothing. A `unit` narrows it to one apartment, and
 * only to an apartment already on the call: a unit the runner did not attach is
 * refused, not created, not guessed and not silently widened back to everything.
 *
 * Widening on a bad unit is the failure worth naming, because it is the tempting
 * one. A resident says "I already paid for four", the model hears "arba" as
 * something else, and a lenient fallback would dispute both flats on a claim
 * about one. Refusing gives the agent an error it can act on; guessing gives
 * the office a dispute nobody made.
 */
type Targets = { ok: true; charges: Charge[] } | { ok: false; error: string };

function targets(ctx: CallContext, args: any): Targets {
  if (!ctx.charges.length) return { ok: false, error: "no charge on this call" };

  const asked = String(args?.unit ?? "").trim();
  if (!asked) return { ok: true, charges: ctx.charges };

  const hit = ctx.charges.filter((c) => c.unit === asked);
  if (!hit.length) {
    return {
      ok: false,
      error: `apartment ${asked} is not on this call — apartments on this call: ` +
        [...new Set(ctx.charges.map((c) => c.unit))].join(", "),
    };
  }
  return { ok: true, charges: hit };
}

/** Move a set of charges to a status. Used by dispute and by the ownership pause. */
async function setStatus(charges: Charge[], status: string) {
  if (!charges.length) return;
  await db.from("charges").update({ status }).in("id", charges.map((c) => c.charge_id));
}

/**
 * payment_tickets has a CHECK that a captured authorisation must carry the call
 * it came from, because the recording IS the authorisation and a ticket nobody
 * can listen to must never be charged. But interactions is normally written by
 * the end-of-call report, which has not fired yet while the agent is still
 * talking. So the first tool call of any call creates the stub row, and the
 * end-of-call report fills in the transcript and audio later.
 */
async function interactionId(ctx: CallContext): Promise<string | null> {
  if (!ctx.callId) return null;

  // Read before write, rather than upsert. An upsert updates on conflict, which
  // would push started_at forward on every tool call until it recorded the last
  // one instead of the first — and started_at is what call duration is measured
  // from. A row that already exists is left exactly as it is.
  const found = await db
    .from("interactions")
    .select("id")
    .eq("external_call_id", ctx.callId)
    .maybeSingle();
  if (found.data?.id) return found.data.id;

  // Both of these were hardcoded — "voice" and "outbound" — from when Vapi was
  // the only caller, and both were already wrong: every WhatsApp interaction
  // written on 8 Aug is filed as an outbound voice call. The dashboard would
  // have reported those as calls that were placed, which is not a display bug
  // but a false statement about what happened.
  //
  // A chat is inbound by definition here: the resident writes first, always.
  const wa = channel(ctx) === "whatsapp";
  const { data } = await db
    .from("interactions")
    .insert({
      external_call_id: ctx.callId,
      channel: wa ? "whatsapp" : "voice",
      direction: wa ? "inbound" : "outbound",
      // The phone is on the call id as `wa:<number>` and nowhere else for chat,
      // so without this the row cannot be tied back to a person at all. On a
      // voice call it is `customer.number`, which until 19 Aug was read here and
      // nowhere else — recorded against the call and then dropped when the
      // ticket was written, which is exactly the number the office needs.
      caller_phone: wa ? ctx.callId.slice(3) : ctx.callerPhone,
      resident_id: ctx.residentId,
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  // Two tools firing at once both miss the select and one insert loses the
  // unique constraint. Re-read rather than fail: the row exists either way.
  if (data?.id) return data.id;
  const retry = await db
    .from("interactions")
    .select("id")
    .eq("external_call_id", ctx.callId)
    .maybeSingle();
  return retry.data?.id ?? null;
}

/**
 * Which front door this row came in through.
 *
 * Hardcoded "voice" at all three insert sites while Vapi was the only caller.
 * WhatsApp writes through this same function now, so every one of them was
 * about to start lying — and a channel column that lies is worse than one that
 * is absent, because every report broken down by channel would have been
 * quietly wrong rather than obviously empty.
 *
 * The `wa:` prefix is minted by the WhatsApp bot's tool nodes, which build a
 * call id of `wa:<phone>` precisely because this function was written for Vapi
 * and expects a call to exist.
 */
// The marker `request_standing_order` finds its own tickets by. Deliberately
// not a status or a type: a standing order is not a category of fault, and
// `requests.type` is constrained to Homies' eleven facility categories.
const STANDING_ORDER_REF = "standing_order";

function channel(ctx: { callId?: string | null }): string {
  return String(ctx?.callId ?? "").startsWith("wa:") ? "whatsapp" : "voice";
}

// ---------------------------------------------------------------------------
// A resident's photo (17 Sep)
// ---------------------------------------------------------------------------
// The old bot filed the resident's photo on the task; ours dropped it. The
// photo reaches Chatwoot, which keeps the file and hands n8n a `data_url`;
// n8n forwards that URL here as `store_media`, and this copies the bytes into
// our own bucket so the ticket never depends on a Chatwoot URL staying valid.
//
// Only Chatwoot's own host may be fetched. The URL arrives from our workflow,
// but a function that will fetch any address it is given is a proxy, and the
// fence costs one line. `data:` is allowed so the probe can run without a
// handset.
const MEDIA_BUCKET = "ticket-media";
const MEDIA_MAX_BYTES = 10 * 1024 * 1024; // the bucket's limit; WhatsApp caps an image at 5 MB
const MEDIA_MAX_PER_MESSAGE = 5;
const MEDIA_HOSTS = ["https://chat.srv1879140.hstgr.cloud/"];
const MEDIA_MIMES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
// Feature 21 (3 Nov): the UChat copy of the bot hands over UChat's own link to
// a photo, so UChat's domain is let through too. No photo had come through
// UChat yet to show its exact host, so MEDIA_HOSTS_EXTRA (comma-separated
// prefixes) adds another as a setting, not a deploy. Still a fence: only these.
const MEDIA_DOMAINS = ["uchat.com.au"];
function mediaAllowed(url: string): boolean {
  if (url.startsWith("data:image/")) return true;
  const extra = (Deno.env.get("MEDIA_HOSTS_EXTRA") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if ([...MEDIA_HOSTS, ...extra].some((h) => url.startsWith(h))) return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && MEDIA_DOMAINS.some((d) => u.hostname === d || u.hostname.endsWith("." + d));
  } catch {
    return false;
  }
}

// The debt call's link goes out as a WhatsApp message through Chatwoot (20
// Sep). Same host as the media fence; the account and the inbox are the ones
// the chat bot lives in. A probe on a test prefix must never create a
// Chatwoot contact, so those numbers are refused before any call is made.
const CHATWOOT = MEDIA_HOSTS[0].replace(/\/$/, "") + "/api/v1/accounts/2";
const WA_INBOX_ID = 1; // the WhatsApp Cloud inbox; the Voice inbox is 2
const TEST_PREFIXES = ["+972599", "+9725000000"];

// The Meta template that carries a payment link across the 24-hour window.
// Wording lives in docs/features/11-whatsapp-bot/templates.md, which is what
// `scripts/wa_templates.py` submits; this name has to match it exactly.
const PAYMENT_TEMPLATE = "payment_link_he";

// 26 Nov: the office email for a receipt, written out, for a tenant who could not catch it on the
// phone (send_email_address). Its template carries it across the window, the way the link's does.
const EMAIL_TEMPLATE = "receipt_email_he";
const OFFICE_EMAIL = Deno.env.get("HOMIES_VERIFICATION_EMAIL") ?? "Office@homies-management.co.il";

// Why a payment link did not reach WhatsApp, in the words the office reads on
// the ticket (22 Sep). A reason not listed here is written as it came.
const LINK_MISS_HE: Record<string, string> = {
  outside_window: "וואטסאפ לא מאפשר הודעה חופשית כי הדייר לא כתב לנו ב-24 השעות האחרונות",
  no_contact: "אין איש קשר בוואטסאפ למספר שרשום אצלנו",
  no_conversation: "לא נפתחה שיחת וואטסאפ למספר שרשום אצלנו",
  unavailable: "שליחת וואטסאפ לא מוגדרת במערכת",
  no_link: "OXS לא החזיר קישור לתשלום",
};
const MONTHS_HE = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי",
  "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

/**
 * The sender as `requests.reported_by_phone` holds it (+E.164). `phoneOf()`
 * parses Israeli numbers only, so on a foreign sender `ctx.callerPhone` is
 * null; the chat envelope still carries the number, and a ticket with no
 * reporter is a ticket nobody can call back (18 Sep, the owner's +63 handset
 * opened 255-1294-26 with no phone on it).
 */
function reporterPhone(ctx: CallContext): string | null {
  if (ctx.callerPhone) return ctx.callerPhone;
  const bare = barePhone(ctx);
  return bare ? "+" + bare : null;
}

/** The bare 972… form, the shape `messages.phone` and `request_media.phone` carry. */
function barePhone(ctx: CallContext): string | null {
  const id = String(ctx.callId ?? "");
  if (id.startsWith("wa:")) return id.slice(3).replace(/\D+/g, "") || null;
  return ctx.callerPhone ? ctx.callerPhone.replace(/^\+/, "") : null;
}

/**
 * The ticket a photo from this phone belongs to right now: the newest one
 * still being worked, opened in the last two hours. E.164 in, because that is
 * what `requests.reported_by_phone` holds.
 */
async function linkableRequest(
  phoneE164: string | null,
): Promise<{ id: string; reference: string } | null> {
  if (!phoneE164) return null;
  const since = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data } = await db
    .from("requests")
    .select("id,reference")
    .eq("reported_by_phone", phoneE164)
    .in("status", ["open", "in_progress", "needs_review"])
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

async function recountImages(requestId: string): Promise<number> {
  const { count } = await db
    .from("request_media")
    .select("id", { count: "exact", head: true })
    .eq("request_id", requestId);
  const n = count ?? 0;
  await db.from("requests").update({ image_count: n }).eq("id", requestId);
  return n;
}

/**
 * A ticket that has just opened takes the photos this phone sent in the hour
 * before it, which is the ordinary order of events: the picture first, the
 * words after. Returns how many it took.
 */
async function adoptMedia(requestId: string, bare: string | null): Promise<number> {
  if (!bare) return 0;
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data } = await db
    .from("request_media")
    .update({ request_id: requestId })
    .is("request_id", null)
    .eq("phone", bare)
    .gte("created_at", since)
    .select("id");
  const n = data?.length ?? 0;
  if (n) await recountImages(requestId);
  return n;
}

/**
 * An apartment number, or nothing.
 *
 * A lobby leak has no apartment, and the prompt says so — but on 8 Aug the
 * model complied with the idea and not the field: it filled `unit` with
 * "שטחים משותפים" ("common areas"). Nothing errors. The row reads correctly to
 * a person and is wrong to every query: `unit IS NULL` no longer finds
 * common-area faults, grouping by unit invents a flat called Common Areas, and
 * the duplicate guard below stops matching, because two lobby leaks phrased
 * differently get two different "units".
 *
 * A model asked to leave a field empty will often name the emptiness instead.
 * So the writer decides, not the prompt: a unit is a short thing with a digit
 * in it, and a label is not a unit.
 */
function unitOf(value: unknown): string | null {
  const v = String(value ?? "").trim();
  if (!v) return null;
  // Long enough to be a phrase, or carrying no digit at all — "קומה ב" and
  // "ground floor" are as wrong as "common areas", and none of them identify a
  // flat. Kept deliberately crude: the cost of dropping an odd real unit is one
  // ticket a human still reads, and the cost of keeping a label is silent.
  if (v.length > 12 || !/\d/.test(v)) return null;
  return v;
}

/**
 * A street or a spoken address, flattened for comparison. Never for display.
 *
 * The quote marks are the point. ז'בוטינסקי arrives with U+05F3, with an ASCII
 * apostrophe, and with nothing at all, from the same person on different days;
 * a transcriber picks whichever it likes. None of those are a different street.
 * `רחוב` and `רח'` are dropped for the same reason — they are the word "street"
 * and carry no information, but they do stop a containment test from matching.
 *
 * Kept identical to `norm()` in scripts/oxs_buildings_sync.py, which writes
 * `buildings.street_norm`. If the two ever disagree the column stops matching
 * what is compared against it, and the symptom is a building that simply
 * cannot be found.
 */
function norm(value: unknown): string {
  return String(value ?? "")
    .replace(/["'`׳״]/g, "")
    .replace(/(^|\s)(רחוב|רח)(\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The one number inside a quoted ticket reference that identifies the ticket.
 *
 * Three shapes reach this, and the middle of one is the end of another:
 *
 *   255-1047-26     ours since 18 Aug   - OXS's shape, serial in the MIDDLE
 *   255-26277-26    theirs, imported    - same shape, five-digit serial
 *   HM-2026-1013    ours before 18 Aug  - serial at the END, 2026 is a year
 *
 * All three are `A-B-C`, so counting segments cannot tell them apart. What can
 * is that only the OXS shape has three NUMERIC segments: `HM` is a prefix we
 * invented and never was a number. So the three-number pattern is tried first
 * and yields its middle; what is left over is the old shape and yields its
 * tail. Reading `2026` out of the old one instead is the failure that matters -
 * it matches nothing, and the resident is told their own ticket does not exist.
 *
 * Matched anywhere in the string rather than against the whole of it, because
 * the model passes what the resident wrote and residents write sentences.
 * Anything with no such pattern is taken as the serial itself: what a resident
 * usually types is `1047`, or says into a phone for a transcriber to render as
 * digits. The four-digit floor is what stops an apartment number in that
 * argument from going looking for a ticket.
 */
// Digits as they are SPOKEN, in both languages.
//
// The agent reads a reference out one digit at a time — "1, 0, 6, 3" — and the
// resident reads it back the same way. What the transcriber then hands over is
// "one zero six three", and on 19 Aug the agent passed exactly that through and
// was told the reference does not exist. It did exist; 255-1063-26 was sitting
// in the table the whole call.
//
// Measured before the fix: "1063", "1, 0, 6, 3", "10 63", "255-1063-26" and
// "HM-2026-1063" all found it. "one zero six three" found nothing. The one form
// a person actually says out loud was the only one that failed.
//
// Hebrew carries both genders because a digit read aloud takes whichever the
// speaker reaches for, and "oh" for zero because English speakers say it more
// often than "zero".
const SPOKEN_DIGITS: Record<string, string> = {
  zero: "0", oh: "0", o: "0", nought: "0",
  one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9",
  "אפס": "0",
  "אחת": "1", "אחד": "1",
  "שתיים": "2", "שניים": "2", "שתי": "2", "שני": "2",
  "שלוש": "3", "שלושה": "3",
  "ארבע": "4", "ארבעה": "4",
  "חמש": "5", "חמישה": "5",
  "שש": "6", "שישה": "6",
  "שבע": "7", "שבעה": "7",
  "שמונה": "8",
  "תשע": "9", "תשעה": "9",
};

/** "one zero six three" -> "1063". Anything not a spoken digit is left alone. */
function digitsFromWords(raw: string): string {
  return raw
    .split(/[\s,.\-–—]+/)
    .map((w) => SPOKEN_DIGITS[w.toLowerCase()] ?? w)
    .join("");
}

// What each category sounds like when somebody says it, in both languages.
//
// A ticket's `type` is chosen by the agent that opened it and is wrong often
// enough to matter — `255-1063-26` reads "elevator issue" and is filed `other`.
// Filtering on the category alone therefore misses the caller's own request;
// dropping the filter instead hands back the whole building, which on 19 Aug
// read another resident's stolen parcel out to a stranger.
//
// Matching the words against the description as well as the category is what
// finds the caller's request without widening to everybody's.
// 5 Oct: mould and damp, and the parking gate, had no words at all. On the live
// run as Assaf Clix the mould ticket (255-1341-26, filed `cleaning`) and the two
// gate tickets (`maintenance`, `locksmith`) could only be found by a category
// the model had to guess right.
const TYPE_WORDS: Record<string, string[]> = {
  elevator: ["elevator", "lift", "מעלית"],
  lighting: ["light", "lighting", "bulb", "נורה", "תאורה", "אור"],
  plumbing: ["leak", "water", "pipe", "drain", "damp", "mold", "mould",
             "נזילה", "מים", "צנרת", "ביוב", "רטיבות", "עובש", "לחות"],
  electrical: ["electric", "power", "socket", "חשמל", "שקע"],
  cleaning: ["clean", "rubbish", "bin", "mold", "mould", "ניקיון", "אשפה", "זבל", "עובש"],
  gardening: ["garden", "tree", "גינה", "עץ", "גינון"],
  pest_control: ["pest", "rat", "cockroach", "מזיקים", "ג'וקים", "עכבר"],
  locksmith: ["lock", "key", "door", "gate", "remote", "מנעול", "מפתח", "דלת", "שער", "שלט"],
  fire_safety: ["fire", "smoke", "extinguisher", "אש", "עשן", "מטפה"],
  maintenance: ["maintenance", "damp", "mold", "mould", "gate", "parking", "remote",
                "תחזוקה", "רטיבות", "עובש", "שער", "חניה", "חניון", "שלט"],
  // Ours, not OXS's (migration 025, 25 Aug): a complaint is a ticket on both
  // channels. The words are what a caller says when asking about one.
  complaint: ["complaint", "noise", "neighbour", "neighbor", "תלונה", "רעש", "שכן", "שכנים"],
  // Ours too (migration 031, 15 Sep): a resident who wants to pay gets a
  // ticket beside the team note, and may ask after it by these words.
  payment: ["payment", "pay", "תשלום", "לשלם", "הסדר"],
};

/** Does this row look like the thing the caller named? */
function matchesType(row: any, type: string): boolean {
  if (!type) return true;
  if (String(row?.type ?? "") === type) return true;
  const words = TYPE_WORDS[type] ?? [type];
  const text = String(row?.description ?? "").toLowerCase();
  return words.some((w) => text.includes(w.toLowerCase()));
}


// The words the agent says for a reference: the middle serial, digit by digit,
// feminine forms — the shape the prompt's own example reads 1042 in,
// "אחת אפס ארבע שתיים". Minted HERE, not in the prompt, because three prompt
// rules and a worked example all failed to stop the model reading the prefix
// (and once dropping a digit: 255042). A string it is handed cannot be
// mis-remembered; a rule can. The prompt's only job left is "say what the
// tool gave you, alone, in its own turn".
const HEB_DIGITS = ["אפס", "אחת", "שתיים", "שלוש", "ארבע", "חמש", "שש", "שבע", "שמונה", "תשע"];
function spokenReference(reference: unknown): string | null {
  const raw = String(reference ?? "");
  const m = raw.match(/^\d+-(\d+)-\d+$/) ?? raw.match(/(\d{4})/);
  if (!m) return null;
  return m[1].split("").map((d) => HEB_DIGITS[Number(d)]).join(" ");
}
// Every return that carries a reference the agent will say aloud goes through
// here, so a new return site cannot quietly ship without the spoken form.
function withSpoken<T extends { reference?: unknown }>(out: T): T {
  const say = spokenReference(out.reference);
  return say ? { ...out, reference_spoken: say } : out;
}

function serialOf(value: unknown): string | null {
  let raw = String(value ?? "").trim();

  // Only when the string does not already carry a serial's worth of digits, so
  // a well-formed reference is never touched by this. A half-and-half string —
  // "255, one zero six three, 26" — still fails, and is left failing on purpose:
  // the agent reads out the middle four and nothing else, so that is not a
  // shape anybody says.
  if (!/\d{4}/.test(raw)) {
    const spoken = digitsFromWords(raw);
    if (/\d{4}/.test(spoken)) raw = spoken;
  }

  const oxs = raw.match(/(\d{3})-(\d{4,6})-(\d{2})(?!\d)/);
  if (oxs) return oxs[2];

  const legacy = raw.match(/(\d{4})-(\d{3,6})(?!\d)/);
  if (legacy) return legacy[2];

  const bare = raw.replace(/\D/g, "");
  return bare.length >= 4 && bare.length <= 6 ? bare : null;
}

/**
 * The active building list, held between invocations.
 *
 * 173 rows of five short columns — about 25KB, and it changes when Homies takes
 * on or drops a building, which is not something that happens during a
 * conversation. Fetching it per tool call would add a round trip to a lookup
 * that sits in the middle of a resident waiting for an answer.
 *
 * Five minutes rather than forever, because an Edge Function instance can live
 * a long time and the failure of a stale list is invisible: a building imported
 * this morning is reported as one we do not manage, and nobody finds out until
 * a resident is turned away.
 */
let buildingCache: { at: number; rows: any[] } | null = null;

async function buildingList(): Promise<any[]> {
  if (buildingCache && Date.now() - buildingCache.at < 5 * 60 * 1000) {
    return buildingCache.rows;
  }
  const { data } = await db.from("buildings")
    .select("id,address,street,street_norm,number,city")
    .eq("active", true);
  // Longest street name first, so `אלתרמן נתן` is tested before a street
  // called `אלתרמן` would be. Containment matches both, and the more specific
  // one has to win — otherwise every address on the two-word street resolves
  // to the one-word one. Sorted here rather than in the query because this is
  // by LENGTH, and `.order()` would sort alphabetically.
  const rows = (data ?? []).sort(
    (a: any, b: any) => b.street_norm.length - a.street_norm.length,
  );
  // A failed fetch is not cached. Caching an empty list would answer "we do not
  // manage that building" for every caller for five minutes.
  if (rows.length) buildingCache = { at: Date.now(), rows };
  return rows;
}

/**
 * Which building a resident just named, if any.
 *
 * Shared by `verify_address`, which reports the outcome to the bot, and by
 * `open_request`, which uses it to file the ticket against the address as we
 * write it. One matcher, because two would drift and the direction they drift
 * is a ticket verified against one building and filed against another.
 *
 * Returns a discriminated outcome rather than a boolean, because the useful
 * answers are not found/not-found. `number_off_street` — the street is real,
 * that number is not — is what lets the caller be told something true instead
 * of being made to repeat themselves.
 */
type Match =
  | { status: "empty" }
  | { status: "found"; building: any; second?: SecondAddress }
  | { status: "street_unknown" }
  | { status: "ambiguous"; candidates: any[] }
  | { status: "need_number" | "number_off_street"; street: any; numbers: string[] };

// A street in Latin letters can never match: `street_norm` is Hebrew for all
// 198 buildings. The owner's 22 Sep call sent "herzl 112" and was told the
// building might not be ours. The hint rides on the street_unknown result so
// the model tries again in Hebrew inside the call instead of closing it.
const LATIN_HINT = "The street was given in Latin letters; buildings are known by their Hebrew "
  + "street names. Call again with the street in Hebrew (Herzl 112 is הרצל 112).";
function latinStreet(said: unknown): boolean {
  const s = String(said ?? "");
  return /[A-Za-z]{3,}/.test(s) && !/[א-ת]/.test(s);
}

// What the chat model is told when open_request cannot open for want of a
// building (27 Sep). Until now the refusal was a bare reason code, and the
// model filled the silence with its own habit: "so that I can open a service
// call and take care of it, I'll need to know which building -- could you
// please give me the street name and building number?" -- a clerk's preamble,
// a promise of work, and no apartment, so the OXS mirror had no reporter to
// name. This is the point of use, the one place the model reads at the moment
// it composes that question. English and without a Hebrew sentence in it, so
// there is nothing to copy; WhatsApp only, because on a call the flat question
// is the intake agent's own business.
const ASK_WHERE = "Nothing was opened. Ask for what is missing in one short question: the "
  + "building (street and number) and, in the same question, the apartment they live in "
  + "if you do not have it yet. If they answer with the building only, open the ticket "
  + "with it; do not ask again. Just ask: no reason why you need it, nothing about what "
  + "you will do with it.";

// What the agent is told when the address they gave is not one we know (20 Dec, Homies: Or on chat
// #255; the owner: "ok lets fix that"). The refusal used to carry the street's managed numbers, and
// the agents said them: "Homies does not manage ארלוזורוב 47; on ארלוזורוב we manage 13 and 17", to
// a tenant of החשמונאים 22 whose building that was, by its other address (a corner building). Homies:
// the bot does not tell people which addresses we manage; when it does not know one, it says so and
// asks whether the building has another name. Every channel, at the point of use. English, with no
// Hebrew sentence in it, so there is nothing to copy.
const OTHER_ADDRESS = "We do not know the address they gave. Do not tell them whether Homies manages "
  + "it, and never name the buildings or house numbers we manage. Say in your own words that the "
  + "address is not familiar to you, and ask whether the building has another address: a building "
  + "on a corner often has two. If they give one, try it. If there is no other, tell them you could "
  + "not find the address with us.";

/**
 * The reporter's own flat from our records, for a WhatsApp sender who did not
 * say it (27 Sep, owner: fill it from the records). `reporter_unit` is the only
 * other source of the flat, and without one the OXS mirror sends no reporter
 * name -- the owner's test depends on that name.
 *
 * Conservative on every axis, because a wrong flat is worse than none:
 *  - the sender's phone must match a resident (the phone is unique);
 *  - that resident's building must resolve to the SAME building the ticket
 *    is being opened in -- a resident reporting a fault elsewhere keeps none;
 *  - an owner whose unpaid charges span several flats gets none, and so does
 *    one whose charges disagree with the flat on file: `residents.unit` names
 *    one flat of possibly several (012), exactly as get_payment_link reads it.
 *
 * Returns the row id as well, so the ticket is attached to the person who
 * wrote rather than to whichever row a building+flat lookup finds first (flat
 * 2 of the test building has two).
 */
async function flatOnFile(phone: string | null, buildingId: string): Promise<{ id: string; unit: string } | null> {
  if (!phone) return null;
  const { data: r } = await db.from("residents")
    .select("id,building,unit").eq("phone", phone).maybeSingle();
  const unit = unitOf(r?.unit);
  if (!r || !unit || !r.building) return null;
  const mm = await matchBuilding(r.building);
  if (mm.status !== "found" || String(mm.building.id) !== buildingId) return null;
  const { data: ch } = await db.from("charges").select("unit")
    .eq("resident_id", r.id).eq("status", "unpaid");
  const units = [...new Set((ch ?? []).map((c: any) => String(c.unit ?? "").trim()).filter(Boolean))];
  if (units.length > 1 || (units.length === 1 && units[0] !== unit)) return null;
  return { id: String(r.id), unit };
}

/**
 * Every resident row on one flat (4 Oct). A flat can carry more than one: the
 * OXS import writes a row per tenant and the demo scripts add their own, so
 * flat 2 of the test building has two אסף קליקס, one holding the charges and
 * one holding nothing. Ten is more than any flat has; the cap only bounds a
 * bad match.
 */
async function flatResidents(building: string, unit: string): Promise<any[]> {
  const { data } = await db.from("residents").select("id,full_name,building,unit")
    .eq("building", building).eq("unit", unit).limit(10);
  return data ?? [];
}

/**
 * Of a flat's rows, the one that owes on that flat, else the first (4 Oct).
 * get_balance used to take whichever row came back first, so a flat with an
 * empty duplicate could read as owing nothing. One row and never a sum: two
 * rows of the same person holding the same months would double the figure.
 */
async function owingFirst(rows: any[], unit: string): Promise<any | null> {
  if (rows.length < 2) return rows[0] ?? null;
  const { data } = await db.from("charges").select("resident_id")
    .in("resident_id", rows.map((r) => r.id)).eq("unit", unit).eq("status", "unpaid").limit(50);
  const owing = new Set((data ?? []).map((c: any) => String(c.resident_id)));
  return rows.find((r) => owing.has(String(r.id))) ?? rows[0];
}

// 4 Oct: `{found: 0}` on its own was read to a caller as "your balance is zero,
// everything is in order" (call 01a1065c; the flat owed ₪2,000). Nothing was
// read, so the answer says so in words. English and with no Hebrew in it, so
// there is no sentence for the agent to repeat.
const NO_BALANCE_READ = "No single apartment matched, so no balance was read: this is NOT a "
  + "zero balance. Say you could not find it, and ask for or check the street, number and "
  + "apartment with them.";

async function matchBuilding(saidRaw: unknown): Promise<Match> {
  const said = norm(saidRaw);
  if (!said) return { status: "empty" };

  const all = await buildingList();

  // 10 Dec (Homies, chat 190): a corner building's second address is that building, as OXS has it,
  // before the street passes below look at the sentence (addresses.ts). `second` rides on the result
  // so open_request and verify_address can tell the agent to name the address Homies uses.
  const second = secondAddressIn(said, norm);
  if (second) {
    const b = all.find((x: any) => x.street_norm === norm(second.is.street)
      && String(x.number) === second.is.number && norm(x.city) === norm(second.is.city));
    if (b) return { status: "found", building: b, second };
  }

  // The house number is asked for as a standalone token, so `14` cannot match
  // inside another number and `6-8` matches as the single thing it is.
  const tokens = new Set(said.split(/[\s,.]+/).filter(Boolean));

  // Pass one: the sentence contains the registered street whole. Substring
  // rather than token overlap, because a street is one or two words said in
  // order, and overlap alone would match `נתן` against every building on a
  // street called אלתרמן נתן.
  let onStreet = all.filter((b: any) => said.includes(b.street_norm));
  let exact = onStreet.filter((b: any) => tokens.has(b.number));

  // Pass two: the street as registered is longer than the street as spoken.
  // `אלתרמן נתן 6-8` is a real address and nobody says the poet's first name —
  // they say אלתרמן. Pass one cannot match that, because the sentence does not
  // contain the whole registered name.
  //
  // Runs only when pass one found nothing, and only ever alongside an exact
  // house number: one shared word is weak evidence, and the number is what
  // makes the pair specific. Words of one or two letters are ignored, because a
  // Hebrew preposition glued to the next word is not a street name.
  if (!exact.length) {
    const partial = all.filter((b: any) =>
      tokens.has(b.number) &&
      b.street_norm.split(" ").some((w: string) => w.length > 2 && tokens.has(w))
    );
    if (partial.length) {
      onStreet = partial;
      exact = partial;
    }
  }

  if (!onStreet.length) return { status: "street_unknown" };

  if (!exact.length) {
    // The street is real. Either no number was said at all, or the one that was
    // said is not a building we manage — a different sentence in each case, so
    // a different answer. `onStreet[0]` is the longest matching street name,
    // because the list is sorted that way, and the numbers offered have to
    // belong to the most specific street the caller named.
    const street = onStreet[0].street_norm;
    const same = onStreet.filter((b: any) => b.street_norm === street);
    return {
      status: /\d/.test(said) ? "number_off_street" : "need_number",
      street: same[0],
      numbers: [...new Set(same.map((b: any) => String(b.number)))].slice(0, 12),
    };
  }

  // Measured 13 Aug: this cannot happen on today's data — street+number is
  // unique across all 173 buildings. Handled anyway, because that is a property
  // of the data and not a promise, and the failure it prevents is a confident
  // wrong answer. `oxs_buildings_sync.py` refuses to write if the uniqueness
  // ever breaks, so reaching here means the sync was bypassed.
  if (exact.length > 1) return { status: "ambiguous", candidates: exact };

  return { status: "found", building: exact[0] };
}

/**
 * Mirror a just-opened ticket into OXS, where Homies' staff actually work.
 *
 * Decided 26 Aug, reversing the read-only rule on this ONE endpoint: the
 * External API v1 grew POST/PUT/DELETE for service_calls (and only for
 * service_calls — finance and general keys cannot even be created with write
 * scope), the owner asked for tickets to land in Homies, and a live
 * create-read-delete round trip was run against the real API before this was
 * written. The rest of OXS stays read-only, forever.
 *
 * Best-effort BY DESIGN. The resident has already been promised the reference
 * by the time this runs, so an OXS outage must not unwrite that promise: any
 * failure here is logged and swallowed, and the ticket lives on in our table
 * exactly as before. The one thing a failure costs is staff seeing the ticket
 * only on the dashboard rather than in OXS.
 *
 * The created call's `_id` is written back to `requests.oxs_ref` — the same
 * column the importer keys on — which is how `oxs_requests_sync.py` recognises
 * this call as ours when it comes back in the feed, instead of minting a
 * duplicate row. The sync skips any oxs_ref held by a row it does not own.
 *
 * Created records carry no OXS user (the spec attributes them to the API key),
 * and `availableToTenants` defaults to false — the resident's own record is
 * OUR ticket; the OXS row is for staff.
 */
/**
 * WHO may be mirrored, 24 Sep. The owner turned the mirror back on, but for
 * ONE number: *"from now on i want to open a ticket it should be opened in oxs
 * as well, for the phone number whenever i send some report using the +63"*.
 *
 * So there are two independent gates and both must be open: the function-side
 * key (`OXS_KEY_REQUESTS`, still pushed only by `--oxs-mirror`) and this
 * allow-list. An empty or missing list mirrors NOBODY, which is the safe
 * default and what a plain `--apply` leaves behind.
 *
 * The list is an env var rather than a constant so that widening it later is a
 * secret change and a redeploy of nothing — but widening it is still a decision
 * about writing into a client's production system, and the 26 Aug rule stands
 * for every number not named here.
 *
 * Compared against the number exactly as WhatsApp gave it, which is the same
 * form `residents.phone` holds and the only form a foreign number survives in
 * (phoneOf() accepts Israeli numbers only).
 */
function oxsMirrorAllowed(reporter: string | null, type: string | null = null,
                          via: string | null = null): boolean {
  // A TICKET ABOUT MONEY IS COLLECTIONS', IN THE CHAT, AND NEVER A CALL IN OXS, for any reporter, the phone list's
  // included. 21 Dec (Homies: Yonatan on Chatwoot conversation 258, "the bot started opening a service call, which
  // was not needed at all"; the owner: "ok lets fix that") that was so for the chat only. 23 Dec, a money question
  // from a debt call went in as a call: "כדאי שקריאות שירות בנושא שירות כספים ייפתחו בצ'אט שיהיה מרוכז במקום אחד,
  // ולא באוקס"; the owner: "ok lets fix that and make sure this wont happen again". So it is every channel now, the
  // debt call's unsent payment link too, which went in from 3 Dec until today. open_request files a ticket about
  // money as `payment` whatever the agent called it (isMoneyTicket, teamnote.ts), and tellCollections pages them.
  if (String(type ?? "") === "payment") return false;
  const list = (Deno.env.get("OXS_MIRROR_PHONES") ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  if (reporter && list.includes(String(reporter).trim())) return true;
  // WHAT may be mirrored, 5 Nov: Yariv, in the 4 Nov review, wants every
  // elevator report opened in OXS itself, classified as elevator, at the
  // address. `OXS_MIRROR_TYPES` lists what goes in for ANY reporter. An entry
  // is a type for every channel ("elevator") or a channel and a type
  // ("whatsapp:elevator"): the owner, 5 Nov, "this should be applied in the
  // chatbot first ... the voice agent". Unset, which is how it ships, it adds
  // nobody: switching it on is the same decision as widening the phone list,
  // and it waits on the owner's go. Test prefixes never qualify, so a probe
  // filing a test ticket against a real building cannot put a call into OXS.
  const entries = (Deno.env.get("OXS_MIRROR_TYPES") ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  if (!type) return false;
  const t = String(type), v = String(via ?? "");
  if (!entries.some((e) => e === t || (v !== "" && e === `${v}:${t}`))) return false;
  return !TEST_PREFIXES.some((p) => String(reporter ?? "").startsWith(p));
}

/**
 * OXS's own fault categories (`facilityCategory._id`), keyed by our
 * `requests.type` -- the same twelve labels oxs_requests_sync.py maps the other
 * way, ids read off the imported calls on 5 Nov (`requests.oxs_category_id`).
 * Until then every mirrored call landed in OXS with no category at all: the 16
 * still open there read `facilityCategory: null`, the two elevator ones too.
 * Anything not listed goes in without one, as before; "payment" never goes in (oxsMirrorAllowed).
 */
const OXS_CATEGORY: Record<string, string> = {
  plumbing: "5ef476151729c50d586095da",     // אינסטלציה
  electrical: "5ef47616a7ab6d0d5a5f8d19",   // חשמל
  lighting: "5ef47615cb85d70d5bf44136",     // תאורה
  elevator: "5f8c65e6acdfa15b7cf34a04",     // מעלית
  cleaning: "5ef476162c45ed0d59ade463",     // ניקיון
  gardening: "5ef476142c45ed0d59ade462",    // גינון
  pest_control: "5ef47614a7ab6d0d5a5f8d18", // הדברה
  locksmith: "5ef476141729c50d586095d9",    // מנעולן
  fire_safety: "5ef842242c45ed0d59ade464",  // כיבוי אש
  maintenance: "5d7f4e0eb184c844297aef58",  // אחזקה
  other: "5f8d5507d5013f3bd712c568",        // אחר
};

/**
 * WHO reported it, in the shape OXS's own records use — 24 Sep.
 *
 * The August mirror sent a building and a sentence and nothing else, so every
 * mirrored call showed a reporter of לא ידוע. The owner, looking at one:
 * *"bro why dont you fill it up?"* — fair, and the fix is not to invent a
 * format. 44 real service calls were read first: `reportedBy.entity` is
 * `payer` on 42 of them, `entityId` / `name` / `apartmentNumber` /
 * `apartmentId` are filled on the same 42, and **`phone` is empty on every
 * single one**. OXS identifies a reporter by their payer record and keeps the
 * phone there, so pushing a phone onto the call would be our shape, not
 * theirs. A round trip (`scripts/check_oxs_mirror.py`) then proved the API
 * honours `reportedBy` on create, which the old docstring said it would not.
 *
 * THE NAME IS ALWAYS THE OXS TENANT'S, NEVER OURS. `residents` can hold two
 * rows for one flat: an `agent`-sourced demo row (the owner's +63 tester is
 * carries a placeholder name) and the genuine imported tenant, which is the
 * only one carrying `oxs_ref`.
 * Only a row that came FROM OXS may go back TO it, matched on the building and
 * the flat the reporter actually lives in. The owner asked for exactly this
 * and asked for it strictly: a report from the tester must read the name of
 * the tenant that flat actually belongs to, not the name on our demo row.
 *
 * Returns null when there is no `oxs`-sourced tenant for the flat, and the
 * call then goes in without a reporter, as before. A blank reporter is
 * recoverable; a wrong name in a client's system is not.
 */
async function oxsReportedBy(
  reporterUnit: string | null, building: string | null, buildingOxsId: string,
  reporterPhone: string | null = null,
) {
  const unit = String(reporterUnit ?? "").trim();
  if (!unit || !building) return null;
  const { data } = await db.from("residents")
    .select("full_name,oxs_ref,phone")
    .eq("building", building).eq("unit", unit).eq("source", "oxs")
    .not("oxs_ref", "is", null).limit(10);
  // One payer on the flat, or the one whose own number reported it; never a
  // guess (payerFor, identity.ts). Until 29 Nov a flat with two payers (an
  // owner and a tenant) always went in as "management company / unknown",
  // even when the bot knew the tenant by his number (Yariv, 255-1455-26).
  const payer = payerFor(data ?? [], reporterPhone);
  if (!payer) return null;
  const out: Record<string, string> = {
    entity: "payer",
    entityId: String(payer.oxs_ref),
    name: String(payer.full_name ?? "").trim(),
    apartmentNumber: unit,
  };
  // apartments.id IS the OXS apartment id (016), the same identity
  // get_payment_link files against. Best-effort: the reporter stands without
  // it, and 2 of the 44 real calls have no apartmentId either.
  const { data: flats } = await db.from("apartments")
    .select("id,number").eq("building_id", buildingOxsId);
  const hits = (flats ?? []).filter((f: any) => String(f.number ?? "").trim() === unit);
  if (hits.length === 1) out.apartmentId = String(hits[0].id);
  return out;
}

async function oxsMirror(
  buildingOxsId: string, description: string, unit: string | null,
  reference: string, rowId: string, reporter: string | null,
  reporterUnit: string | null, building: string | null,
  reporterName: string | null = null, callback: string | null = null,
  type: string | null = null, via: string | null = null,
) {
  const key = Deno.env.get("OXS_KEY_REQUESTS") ?? "";
  if (!key) return; // not configured: the mirror is off, the ticket is fine
  // Not on the allow-list: our ticket stands, OXS never hears about it. Silent
  // by design -- this is the ordinary path for every real resident.
  if (!oxsMirrorAllowed(reporter, type, via)) return;
  // Never fatal: a reporter we cannot resolve costs a name on the call, not
  // the call. The resident already holds the reference by the time we are here.
  let by: Record<string, string> | null = null;
  try {
    by = await oxsReportedBy(reporterUnit, building, buildingOxsId, reporter);
  } catch (err) {
    console.error("oxs reporter lookup failed", String(err).slice(0, 120));
  }
  const category = OXS_CATEGORY[String(type ?? "")] ?? null;
  const post = (withCategory: boolean) =>
    fetch("https://api.oxs.co.il/api/external/v1/service-calls", {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        buildingId: buildingOxsId,
        // Both shapes, because the API accepts the nested one and reads it
        // back nested; the flat copy is harmless and survives a spec change.
        ...(by ? { reportedBy: by, serviceCallData: { reportedBy: by } } : {}),
        // Their category, so the call lands classified (Yariv, 4 Nov: "open
        // it in OXS, classify it as elevator, at this address"). The spec
        // lists only buildingId, apartmentId and description, as it once
        // listed no reportedBy either, which the API honours.
        ...(withCategory && category ? { facilityCategory: category } : {}),
        // Staff-facing, so it carries what a dispatcher needs at a glance:
        // the fault, the flat when the fault is in one, and our reference so
        // the two systems can be joined by a human as well as by oxs_ref.
        description: description
          + (unit ? ` (דירה ${unit})` : "")
          + ` [בוט, סימוכין ${reference}]`
          + reporterLine(reporterName, callback),
      }),
    });
  try {
    let r = await post(true);
    let d = await r.json().catch(() => null);
    // A category OXS will not take must never cost the call itself: filed
    // again without it, which is exactly the call the mirror made before.
    if (category && !(d?.status === 1 && d?.data?._id)) {
      console.error("oxs mirror refused the category, filing without it",
                    r.status, JSON.stringify(d).slice(0, 160));
      r = await post(false);
      d = await r.json().catch(() => null);
    }
    const oxsId = d?.data?._id;
    if (d?.status === 1 && oxsId) {
      await db.from("requests").update({ oxs_ref: String(oxsId) }).eq("id", rowId);
    } else {
      console.error("oxs mirror refused", r.status, JSON.stringify(d).slice(0, 200));
    }
  } catch (err) {
    console.error("oxs mirror failed", String(err).slice(0, 200));
  }
}

// ---------------------------------------------------------------------------
// What a ticket gains after it opens, into its OXS call (28 Nov)
// ---------------------------------------------------------------------------
// The mirror above files a call once, with the first sentence. Yariv, 28 Nov,
// on a call it filed: the tenant's photos and "more than half of her
// complaints" were not in it; they were on our row only, and staff work in
// OXS. So whenever a ticket that has an OXS call grows -- add_request_detail,
// a second report folded into it, photos -- its call gets a treatment note
// with what OXS does not hold yet (oxsnotes.ts says what that is). OXS
// notifies no one of a note (API rev 1.9). The owner: "go ahead with the
// notes fix".
//
// Best-effort, like the mirror: a refused note costs a line in OXS, never the
// ticket, which stands in our table. It runs after the tool has answered.

/** The dashboard, where a ticket's photos are seen when OXS cannot take them as files. */
const DASHBOARD_URL = Deno.env.get("DASHBOARD_URL") ?? "https://homies-dashboard.vercel.app";

// A tenant writes in bursts: on 27 Nov three photos came as three messages in
// 14 seconds, and five lines followed within four minutes. Each change waits
// this long and then gives way to a later one, whose own run reads everything
// still missing, so a burst lands as one or two notes rather than eight.
const OXS_NOTE_WAIT_MS = 20_000;

/**
 * The fields the note sync reads, and compares across its wait. `photos` is
 * counted from our own copies, never `image_count`: on a call imported from
 * OXS that column holds OXS's own photos (oxs_requests_sync.py), which OXS
 * already shows.
 */
async function noteRow(requestId: string): Promise<any | null> {
  const [{ data }, { count }] = await Promise.all([
    db.from("requests")
      .select("id,reference,description,status,building,oxs_ref,opened_via,created_at,reported_by_phone")
      .eq("id", requestId)
      .maybeSingle(),
    db.from("request_media").select("id", { count: "exact", head: true }).eq("request_id", requestId),
  ]);
  return data ? { ...data, photos: count ?? 0 } : null;
}

/**
 * The OXS call behind one of our tickets, with what its notes endpoint takes:
 * OXS's taskNumber and the call's own building.
 *
 * An imported call's taskNumber IS our reference (oxs_requests_sync.py). For
 * one the mirror filed we hold only OXS's `_id`, which the one-call endpoints
 * refuse (403, scripts/check_oxs_mirror.py). So the building's calls opened
 * within a day of our row are listed and matched on `_id`, as the sync finds
 * a mirrored call that closed. Open or in treatment only: a note on a closed
 * call is a note nobody reads.
 */
async function oxsCallOf(row: any, key: string): Promise<{ call: any; task: string; building: string } | null> {
  const list = async (params: Record<string, string>): Promise<any[]> => {
    const r = await fetch(`${OXS_BASE}/service-calls?${new URLSearchParams(params)}`, {
      headers: { "x-api-key": key, accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) {
      console.error("oxs notes: list refused", r.status, JSON.stringify(d).slice(0, 160));
      return [];
    }
    const data = d.data ?? d;
    return Array.isArray(data) ? data : Array.isArray(data?.finalList) ? data.finalList : [];
  };

  let call: any = null;
  let fallback = "";
  if (row.opened_via === "oxs") {
    const task = String(row.reference ?? "");
    if (!task) return null;
    call = (await list({ taskNumber: task, status: "open,handling" }))
      .find((c) => String(c?.taskNumber) === task) ?? null;
  } else {
    const id = String(row.oxs_ref ?? "");
    const at = Date.parse(String(row.created_at ?? ""));
    if (!OXS_ID.test(id) || !row.building || !Number.isFinite(at)) return null;
    const m = await matchBuilding(row.building);
    if (m.status !== "found") return null;
    fallback = String(m.building.id);
    const day = (shift: number) => new Date(at + shift * 86_400_000).toISOString().slice(0, 10);
    call = (await list({ buildingId: fallback, status: "open,handling", dateStart: day(-1), dateEnd: day(1) }))
      .find((c) => String(c?._id) === id) ?? null;
  }
  const b = call?.buildingId;
  const building = (typeof b === "string" ? b : String(b?._id ?? "")) || fallback;
  const task = String(call?.taskNumber ?? "");
  return call && task && building ? { call, task, building } : null;
}

/** One treatment note on an OXS call. True when OXS took it. */
async function oxsNote(key: string, task: string, building: string, text: string): Promise<boolean> {
  const r = await fetch(`${OXS_BASE}/service-calls/${encodeURIComponent(task)}/notes`, {
    method: "POST",
    headers: { "x-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ buildingId: building, text }),
    signal: AbortSignal.timeout(10_000),
  });
  const d = await r.json().catch(() => null);
  if (r.ok && d?.status === 1) return true;
  console.error("oxs note refused", task, r.status, JSON.stringify(d).slice(0, 200));
  return false;
}

/** A ticket's photos, oldest first, as our bucket holds them. */
async function ticketPhotos(requestId: string): Promise<OurPhoto[]> {
  const { data } = await db
    .from("request_media")
    .select("storage_path,mime,file_size,created_at")
    .eq("request_id", requestId)
    .order("created_at", { ascending: true });
  return (data ?? []) as OurPhoto[];
}

/**
 * One call as GET /service-calls/:taskNumber gives it, with its `attachments`
 * (API rev 1.12) and its treatment log. The list oxsCallOf reads is not
 * documented to carry `attachments`, and the room on a call is counted from it.
 */
async function oxsCallByTask(key: string, task: string, building: string): Promise<any | null> {
  const r = await fetch(
    `${OXS_BASE}/service-calls/${encodeURIComponent(task)}?${new URLSearchParams({ buildingId: building })}`,
    { headers: { "x-api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(10_000) },
  );
  const d = await r.json().catch(() => null);
  if (!r.ok || d?.status !== 1) {
    console.error("oxs call read refused", task, r.status, JSON.stringify(d).slice(0, 160));
    return null;
  }
  const call = Array.isArray(d.data) ? d.data[0] : d.data;
  return call && typeof call === "object" ? call : null;
}

/**
 * One photo onto an OXS call, as a file (API rev 1.12): it shows under the
 * call's images, its log gets "קובץ צורף: <name>", and no one is notified. One
 * file a request, so a refusal costs that photo only. A 409 means the call's
 * files changed while OXS handled ours and nothing was added: once more.
 * True when OXS took it.
 */
async function oxsAttach(key: string, task: string, building: string, photo: OurPhoto): Promise<boolean> {
  const { data: blob, error } = await db.storage.from(MEDIA_BUCKET).download(photo.storage_path);
  if (error || !blob) {
    console.error("oxs attach: no file in the bucket", task, String(error?.message ?? "").slice(0, 120));
    return false;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const form = new FormData();
    form.append("buildingId", building);
    form.append("file", new File([blob], photoFileName(photo.storage_path), { type: photo.mime }));
    const r = await fetch(`${OXS_BASE}/service-calls/${encodeURIComponent(task)}/attachments`, {
      method: "POST",
      headers: { "x-api-key": key },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    const d = await r.json().catch(() => null);
    if (r.ok && d?.status === 1) return true;
    if (r.status === 409 && attempt === 0) {
      await new Promise((res) => setTimeout(res, 1_500));
      continue;
    }
    console.error("oxs attach refused", task, r.status, JSON.stringify(d).slice(0, 200));
    return false;
  }
  return false;
}

/**
 * Bring a ticket's OXS call up to what our row holds: the parts of the
 * description it lacks as one note, and the photos as files (API rev 1.12).
 * Whatever photo OXS could not take as a file is still counted in a note, with
 * where to see it, when the count is higher than the call's last photos note.
 * Never throws.
 */
async function oxsNotesSync(requestId: string, waitMs = OXS_NOTE_WAIT_MS): Promise<void> {
  try {
    const key = Deno.env.get("OXS_KEY_REQUESTS") ?? "";
    if (!key) return; // the mirror is off, and so are its notes
    const before = await noteRow(requestId);
    if (!before) return;
    // The jitter keeps two runs that woke together from writing the same note.
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs + Math.random() * 3_000));
    const row = await noteRow(requestId);
    // Something changed during the wait: that change has its own run, which
    // will read what this one would have written.
    if (!row || row.description !== before.description || row.photos !== before.photos) return;
    if (!["open", "in_progress", "needs_review"].includes(String(row.status))) return;
    // A test number's ticket never reaches OXS, as with the mirror.
    if (TEST_PREFIXES.some((p) => String(row.reported_by_phone ?? "").startsWith(p))) return;
    const found = await oxsCallOf(row, key);
    if (!found) return;
    const parts = missingParts(row.description, found.call);
    if (parts.length) await oxsNote(key, found.task, found.building, detailNote(parts));
    if (row.photos > 0) {
      // The photos as files (2 Dec, API rev 1.12; the owner: "go ahead and build
      // the photo upload to oxs"), read against the call's own log so none goes twice.
      const photos = await ticketPhotos(requestId);
      const call = (await oxsCallByTask(key, found.task, found.building)) ?? found.call;
      let onCall = photosSent(photos, call);
      for (const photo of photosToSend(photos, call)) {
        if (await oxsAttach(key, found.task, found.building, photo)) onCall++;
      }
      // What OXS did not take as a file (a WEBP, a call already holding its 10,
      // a refusal) is still counted, with where to see it (28 Nov).
      if (onCall < photos.length && row.photos > photosNoted(call)) {
        await oxsNote(key, found.task, found.building,
                      photosNote(row.photos, ticketLink(DASHBOARD_URL, String(row.reference))));
      }
    }
  } catch (err) {
    console.error("oxs notes failed", String(err).slice(0, 200));
  }
}

/** After a tool has answered: what the ticket gained goes to its OXS call. Never for a probe. */
function oxsNotesLater(requestId: unknown, ctx: CallContext): void {
  if (!requestId || isProbeCall(ctx.callId)) return;
  background(oxsNotesSync(String(requestId)));
}

/** The address as we write it, or "" when what was said resolves to nothing. */
async function canonicalAddress(said: unknown): Promise<string> {
  const m = await matchBuilding(said);
  return m.status === "found" ? String(m.building.address) : "";
}

/**
 * Did we place this call, or did it come to us?
 *
 * It decides whether `ctx.building` and `ctx.unit` may be believed, and getting
 * it wrong is what put somebody else's address on a ticket on 19 Aug. Outbound,
 * the campaign runner attached the address and the model is not allowed to
 * overwrite it. Inbound, an address on the call did not come from the caller —
 * it came from whatever started the call, which on the demo page was a debt
 * campaign's file for an unrelated person. The caller who says "Herzo" and does
 * not know their apartment must not end up with a ticket reading Herzl 14,
 * flat 12.
 *
 * A dialled call always carries either the resident we dialled or the charges we
 * rang about; the runner cannot place one without them. An inbound call carries
 * neither, however much else is attached to it. So this is the test, rather than
 * "is `building` set" — the whole point is that `building` was set and wrong.
 */
function dialled(ctx: CallContext): boolean {
  return Boolean(ctx.residentId || ctx.charges.length);
}

/** The one full name on file for a number (30 Oct): the resident rows that carry
 *  it, as the bot's `Who is writing?` reads them. Two different names on one
 *  number is no answer, and the sender is asked. */
async function nameOnFile(phone: string | null): Promise<string | null> {
  if (!phone) return null;
  const { data } = await db.from("residents").select("full_name").eq("phone", phone);
  const names = [...new Set((data ?? []).map((r: any) => reporterNameOf(r.full_name)).filter(Boolean))];
  return names.length === 1 ? String(names[0]) : null;
}

/** The name on the resident row of a call we placed (feature 17): the debt
 *  agent's ticket carries the person it rang, and nobody is asked. */
async function residentName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const { data } = await db.from("residents").select("full_name").eq("id", id).maybeSingle();
  return reporterNameOf(data?.full_name);
}

// ---------------------------------------------------------------------------
// The voice team note (14 Sep)
// ---------------------------------------------------------------------------
// The inbound voice agent is the whole support desk, like the chatbot since
// 13-14 Sep: past its threshold it calls `notify_team` and tells the caller
// the team knows. On WhatsApp the n8n workflow makes that true by paging a
// Chatwoot team on the resident's conversation. A voice call has no
// conversation, so this function posts to the n8n workflow "Homies — Voice
// team note" (scripts/n8n_voice_note.py), which gives the call one in the
// Voice inbox and hands it to the same sub-workflow. Fire and forget: n8n
// answers on receipt, this waits at most a few seconds, and nothing here can
// fail the tool call -- the caller is mid-sentence.
//
// The inbound intake assistant on Vapi. Hardcoded the way the reference
// format is: it changes when the assistant is recreated, which is an event,
// not a config drift. The English twin is deliberately absent: nobody calls
// it, and a note from it would page a team about a comparison run.
const INTAKE_ASSISTANT_ID = "8894680c-03af-43f6-a75b-f828872833cc";
// 16 Sep: a second id for the same agent. The live account's wallet hit
// -$0.03 and refused every call, so the demo runs on a fresh Vapi account
// where `vapi_sync.py` (which matches by NAME, not id) minted new
// assistants. An id is a fact about one account and this Set is what
// decides whether a voice team note reaches Chatwoot at all, so the demo
// agent joins rather than replaces: both accounts work, and going back is
// swapping keys, not editing this file again.
const INTAKE_ASSISTANT_DEMO = "827bfddd-05cc-417b-99f5-17eec76528e6";
// 20 Sep: the ninth account. Same rule -- it JOINS the set, so every
// account that still holds an intake assistant keeps paging the team.
const INTAKE_ASSISTANT_DEMO9 = "4cbbcbe7-3e5e-4bd8-b4b3-024bd56f7187";
// 4 Oct: the tenth account (the ninth's wallet at -$0.17), a one-to-one copy.
const INTAKE_ASSISTANT_DEMO10 = "00d91473-1aaa-4a57-a380-ca5bb2b7f1af";
// 23 Oct: Yariv's own account (the client's), on the owner's word; the tenth's wallet
// was at -$0.16. A one-to-one copy by vapi_transfer.py.
const INTAKE_ASSISTANT_YARIV = "10ae859a-f764-4b38-9154-cd8e82eb3a27";
// The debt agent on the same account. Only the 208 line's router names it
// (feature 18); an account move changes it here beside the intake id.
const DEBT_ASSISTANT_YARIV = "4bc03b57-018c-41bc-9c80-1b912b55496c";
const INTAKE_ASSISTANT_IDS = new Set([
  INTAKE_ASSISTANT_ID, INTAKE_ASSISTANT_DEMO, INTAKE_ASSISTANT_DEMO9, INTAKE_ASSISTANT_DEMO10,
  INTAKE_ASSISTANT_YARIV,
]);

function isIntake(ctx: CallContext): boolean {
  // The assistant id, and nothing else. A "voice and not dialled" fallback
  // was here for an hour on 14 Sep and turned check_tools.py's debt probe
  // (no assistant on the envelope, no charges) into a Voice-inbox page
  // (conversation 60). Every real Vapi message carries call.assistantId; an
  // envelope without one is a probe, and a probe pages nobody.
  return !!ctx.assistantId && INTAKE_ASSISTANT_IDS.has(ctx.assistantId);
}

/** The debt agent on the live account, by id for the same reason as isIntake (19 Nov). */
function isDebtAgent(ctx: CallContext): boolean {
  return !!ctx.assistantId && ctx.assistantId === DEBT_ASSISTANT_YARIV;
}

/**
 * Who the Chatwoot contact is. The CALL is the identity (`voice:call:<id>`),
 * because it is the one thing that cannot change between the first note of
 * a call and the third: the address usually arrives after the ask, and an
 * identity built on the address opened a second thread mid-call with the
 * same notes on it (measured on the first live probe, 14 Sep). The
 * apartment, canonical, is the contact's NAME instead -- that is how a
 * later call from the same flat finds the same contact (the number too,
 * when there is one), so the sub-workflow's 24-hour guard sees the repeat.
 */
async function voiceLabel(building: unknown, unit: unknown): Promise<string> {
  const b = (await canonicalAddress(building)) || String(building ?? "").trim();
  const u = unitOf(unit) ?? String(unit ?? "").trim();
  return b && u ? `${b} דירה ${u}` : "";
}
function voiceIdentity(callId: string): string {
  return `voice:call:${callId}`;
}

type VoiceNote = {
  call_id: string; phone: string; building: string; unit: string; identifier: string; label: string;
  reason: string; department: string; description: string; source: "tool" | "backstop";
  /** Who called, when known: the name a WhatsApp contact opened for them gets. Not sent to n8n. */
  name?: string;
  /** Set when the matter came up in the chat itself (tellCollections): the note says so, not "on the phone". */
  channel?: "whatsapp";
};

/**
 * The caller's WhatsApp chat with us, for the team to answer them in (3 Dec).
 *
 * Homies' report on a test debt call, then the owner: "go ahead and fix all of
 * them". The tenant asked to pay by bank transfer and was told a collections
 * representative would contact her with the account details; the hand-over
 * went into the Voice inbox, where nothing the team types reaches the caller.
 * So when the caller's number has a WhatsApp chat with us, the hand-over goes
 * there ("Homies — Voice team note" takes `wa_conv_id`, channel `phone`), and
 * outside WhatsApp's 24 hours the team sends the approved template
 * homies_message_he. A chat is OPENED only for an Israeli mobile, which can be
 * on WhatsApp; any other number (a landline, a number abroad) uses a chat that
 * already exists, or none, and then the Voice inbox stays, as before. A closed
 * chat is reopened, as the bot itself does after it answers, because the
 * team's views and the hand-over ticker read open chats only.
 */
async function whatsappChatFor(phone: string, name: string): Promise<number | null> {
  const p = String(phone ?? "").trim();
  if (!/^\+\d{8,15}$/.test(p) || TEST_PREFIXES.some((x) => p.startsWith(x))) return null;
  const admin = Deno.env.get("CHATWOOT_API_TOKEN") ?? "";
  if (!admin) return null;
  try {
    const conv = await chatwootConversationFor(admin, p, name || p, isMobile(p));
    if (!conv.ok) return null;
    const meta = await cw(admin, "GET", `/conversations/${conv.convId}`);
    if (meta.status >= 300) return null;
    if (meta.j?.status !== "open") {
      const t = await cw(admin, "POST", `/conversations/${conv.convId}/toggle_status`, { status: "open" });
      if (t.status >= 300) {
        console.error("whatsapp hand-over chat not reopened", t.status, conv.convId);
        return null;
      }
    }
    return conv.convId;
  } catch (e) {
    console.error("whatsapp hand-over chat failed", p.slice(-4), String(e).slice(0, 120));
    return null;
  }
}

/** POST the note to n8n. Never throws; true when n8n took it. */
async function voiceNote(payload: VoiceNote): Promise<boolean> {
  const url = Deno.env.get("N8N_VOICE_NOTE_URL") ?? "";
  const secret = Deno.env.get("N8N_VOICE_NOTE_SECRET") ?? "";
  if (!url || !secret) {
    console.warn("voice note OFF: N8N_VOICE_NOTE_URL / N8N_VOICE_NOTE_SECRET unset", payload.call_id);
    return false;
  }
  const { name, ...note } = payload;
  const wa = await whatsappChatFor(payload.phone, String(name ?? "").trim() || payload.label);
  if (!wa && payload.channel === "whatsapp") {
    // The Voice inbox tells the team to phone the tenant about a call, and there was none.
    console.error("chat note: no chat to write it in", payload.phone.slice(-4));
    return false;
  }
  const body = JSON.stringify(wa ? { ...note, wa_conv_id: wa } : note);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-homies-secret": secret,
                   "user-agent": "homies-debt-tools/1.0" },
        body,
        signal: ac.signal,
      });
      if (res.ok) return true;
      console.error("voice note refused", res.status, payload.call_id, payload.source);
    } catch (e) {
      console.error("voice note failed", attempt, payload.call_id, String(e));
    } finally {
      clearTimeout(timer);
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// A ticket about money, told to Collections in the chat (23 Dec)
// ---------------------------------------------------------------------------
// It is not in OXS (oxsMirrorAllowed), so this note is how anyone hears of it. Until today that hung on the AI
// calling its hand-over as well as opening the ticket: on 6 Dec the chat's 255-1477-26 paged nobody, and on 23 Dec
// a debt call's 255-1509-26 did not either. The note goes where every hand-over goes: the tenant's WhatsApp chat,
// or, for a call from a number with none, the Voice inbox.
//
// The WhatsApp bot and the incoming agent are told to page Collections themselves, so they get 25 seconds first
// (the bot's own note came 6, 7 and 9 seconds after its December payment tickets) and this stays silent if they
// did. The debt agent's tool pages for other things (a bank transfer, a flat that is not theirs), so its ticket is
// told at once, always; the same words twice are one note in "Hand to a person".
const MONEY_NOTE_WAIT_MS = 25_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

type MoneyTicket = {
  reference: string; description: string; building: string; unit: string | null;
  name: string | null; phone: string | null; owed: number; reason?: "payment" | "billing";
};

/** Whether Collections was told of a money matter by the agent itself: on this call, or in this chat. */
async function collectionsTold(ctx: CallContext, phone: string, openedAt: number): Promise<boolean> {
  try {
    if (channel(ctx) !== "whatsapp") {
      const { data } = await db.from("call_outcomes").select("id")
        .eq("interaction_id", await interactionId(ctx))
        .in("transfer_reason", ["payment", "billing", "bank_transfer"]).limit(1);
      return !!data?.length;
    }
    const admin = Deno.env.get("CHATWOOT_API_TOKEN") ?? "";
    const conv = admin ? await chatwootConversationFor(admin, phone, "", false) : null;
    if (!conv?.ok) return false;
    const c = await cw(admin, "GET", `/conversations/${conv.convId}`);
    return c.status < 300 && moneyTold(c.j, openedAt, Date.now());
  } catch (e) {
    console.error("money ticket: could not read whether Collections knows", String(e).slice(0, 120));
    return false;
  }
}

/** Run it with background(): it can wait, and nothing here may hold or fail the tool's answer. Never throws. */
async function tellCollections(ctx: CallContext, t: MoneyTicket): Promise<void> {
  try {
    const phone = String(t.phone ?? "").trim();
    if (isProbeCall(ctx.callId) || TEST_PREFIXES.some((p) => phone.startsWith(p))) return;
    const chat = channel(ctx) === "whatsapp", debt = isDebtAgent(ctx);
    // A call that names no agent of ours is a probe (isIntake says why), and a probe pages nobody.
    if (!chat && !debt && !isIntake(ctx)) return;
    const openedAt = Date.now();
    if (!debt) {
      await pause(MONEY_NOTE_WAIT_MS);
      if (await collectionsTold(ctx, phone, openedAt)) return;
    }
    const note: VoiceNote = {
      call_id: ctx.callId, phone, building: t.building, unit: t.unit ?? "",
      identifier: voiceIdentity(ctx.callId), label: await voiceLabel(t.building, t.unit),
      reason: t.reason ?? moneyNoteReason(t.description), department: "collections",
      description: moneyNoteText({ who: t.name, description: t.description, reference: t.reference,
                                   owed: t.owed, debtCall: debt }),
      source: "tool", name: t.name ?? "",
      ...(chat ? { channel: "whatsapp" as const } : {}),
    };
    let told = await voiceNote(note);
    if (!told) {
      await pause(MONEY_NOTE_WAIT_MS);
      told = await voiceNote(note);
    }
    if (told) console.log("money ticket", t.reference, "told to Collections");
    else console.error("money ticket", t.reference, "NOT told to Collections");
  } catch (e) {
    console.error("money ticket", t.reference, "NOT told to Collections", String(e).slice(0, 160));
  }
}

// ---------------------------------------------------------------------------
// A standing order asked for on WhatsApp (5 Nov 2026, Yariv's change 3)
// ---------------------------------------------------------------------------
// OXS's API has one-time payments only, so nothing here can set a standing
// order up. Homies, at the 4 Nov review: the request goes to the collections
// team by email, not into another system they would have to watch ("I don't
// want another system I need to monitor every time"). So it is recorded, once
// per number, the way the phone agent's request is (same marker, same words for
// the office), and emailed. Never mirrored into OXS.
//
// THE EMAIL. Supabase cannot reach the mail ports, so this posts to the n8n
// workflow "Homies — Standing order email" (scripts/n8n_standing_order_email.py),
// which sends it. Same contract as voiceNote: a header secret, answered on
// receipt, a few seconds at most, and it never fails the tool call, because the
// request is already recorded when it runs.
type StandingOrderMail = {
  reference: string; name: string; phone: string; building: string; unit: string;
  said: string; channel: string;
};

async function standingOrderMail(payload: StandingOrderMail): Promise<boolean> {
  const url = Deno.env.get("N8N_STANDING_ORDER_URL") ?? "";
  const secret = Deno.env.get("N8N_STANDING_ORDER_SECRET") ?? "";
  if (!url || !secret) {
    console.warn("standing order email OFF: N8N_STANDING_ORDER_URL / N8N_STANDING_ORDER_SECRET unset",
      payload.reference);
    return false;
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-homies-secret": secret,
                   "user-agent": "homies-debt-tools/1.0" },
        body: JSON.stringify(payload),
        signal: ac.signal,
      });
      if (res.ok) return true;
      console.error("standing order email refused", res.status, payload.reference);
    } catch (e) {
      console.error("standing order email failed", attempt, payload.reference, String(e));
    } finally {
      clearTimeout(timer);
    }
  }
  return false;
}

// WHO. The number they write from, as every WhatsApp tool reads it. A number on
// file gives the name, the building and the flat, and nobody is asked anything.
// A number not on file needs them from what they wrote, because collections must
// know whose payment it is: the building goes through matchBuilding and answers
// in open_request's words (building_found false and why), and `need_name` asks
// for the full name. The same request again is the same request: one open per
// number with no time window, as the phone agent's, and no second email.
async function standingOrderByChat(args: any, ctx: CallContext) {
  const phone = reporterPhone(ctx);
  if (!phone) return { ok: false, error: "no sender number" };
  const said = String(args?.said ?? "").trim().slice(0, 500);

  const { data: open } = await db.from("requests").select("reference")
    .eq("oxs_ref", STANDING_ORDER_REF).eq("reported_by_phone", phone)
    .in("status", ["open", "in_progress", "needs_review"]).limit(1);
  if (open?.length) {
    return { ok: true, recorded: true, recorded_now: false, already_recorded: true,
             reference: open[0].reference };
  }

  const { data: rows } = await db.from("residents").select("id,full_name,building,unit")
    .eq("phone", phone).limit(2);
  const r = rows?.length === 1 ? rows[0] : null;
  let building = r ? String(r.building ?? "").trim() : "";
  let unit = r ? unitOf(r.unit) : null;
  if (!building) {
    const m = await matchBuilding(args?.building);
    if (m.status === "found") {
      building = String(m.building.address);
      unit = unitOf(args?.unit);
    } else if (m.status === "need_number") {
      return { ok: true, recorded: false, building_found: false, reason: "need_number",
               street: m.street.street };
    } else if (m.status === "number_off_street") {
      return { ok: true, recorded: false, building_found: false, reason: "number_not_on_street",
               note: OTHER_ADDRESS };
    } else if (m.status === "ambiguous") {
      return { ok: true, recorded: false, building_found: false, reason: "ambiguous",
               candidates: m.candidates.map((b: any) => b.address).slice(0, 5) };
    } else if (m.status === "street_unknown" && /\d/.test(String(args?.building ?? ""))) {
      return { ok: true, recorded: false, building_found: false, reason: "street_unknown",
               note: OTHER_ADDRESS };
    }
  }
  const name = (r ? reporterNameOf(r.full_name) : null) ?? reporterNameOf(args?.reporter_name);
  if (!name) return { ok: true, recorded: false, reason: "need_name" };
  if (!building) return { ok: true, recorded: false, reason: "need_building", note: ASK_WHERE };

  const { data, error } = await db.from("requests").insert({
    resident_id: r?.id ?? null,
    interaction_id: await interactionId(ctx),
    type: "other",
    description:
      "בקשה להוראת קבע. הדייר ביקש בוואטסאפ להסדיר את התשלום החודשי " +
      "בהוראת קבע — יש ליצור איתו קשר להסדרה." + (said ? " מה שכתב: " + said : ""),
    building,
    unit,
    urgency: "normal",
    opened_via: channel(ctx),
    reported_by_phone: phone,
    reported_by_name: name,
    oxs_ref: STANDING_ORDER_REF,
  }).select("reference").single();
  if (error) return { ok: false, error: error.message };

  const emailed = await standingOrderMail({
    reference: data.reference, name, phone, building, unit: unit ?? "", said, channel: "whatsapp",
  });
  console.log("standing order", data.reference, emailed ? "handed to the email" : "NOT emailed");
  return { ok: true, recorded: true, recorded_now: true, reference: data.reference };
}

// An incoming call (8 Nov 2026, Yariv's change 3 on the phone, after WhatsApp's).
// WHO. The call's own number, as every phone tool reads it: on file for exactly
// one tenant, it gives the name, the building and the flat, and nobody is asked
// anything. Staff ringing from inside the office have no number (callNumberOf),
// and a foreign one is dropped (phoneOf), so otherwise the name and a number to
// reach them come the way a ticket's do (ticketGate: need_name, then
// need_phone), and the building through matchBuilding in open_request's words.
// The name is required here whatever NAME_REQUIRED_CHANNELS says: collections
// has to know whose payment it is.
// THE SAME REQUEST AGAIN. One open per tenant on file, or per the call's own
// number. A number typed on the call finds nothing: anyone can say anyone's
// number, and "already recorded" would tell them about someone else's request.
// Same marker as the other two paths, the same email, never mirrored into OXS.
async function standingOrderByCall(args: any, ctx: CallContext) {
  const said = String(args?.said ?? "").trim().slice(0, 500);
  const callPhone = reporterPhone(ctx);
  let r: any = null;
  if (callPhone) {
    const { data: rows } = await db.from("residents").select("id,full_name,building,unit")
      .eq("phone", callPhone).limit(2);
    r = rows?.length === 1 ? rows[0] : null;
  }

  if (r || callPhone) {
    let open = db.from("requests").select("reference").eq("oxs_ref", STANDING_ORDER_REF)
      .in("status", ["open", "in_progress", "needs_review"]).limit(1);
    open = r ? open.eq("resident_id", r.id) : open.eq("reported_by_phone", callPhone);
    const { data: had } = await open;
    if (had?.length) {
      return withSpoken({ ok: true, recorded: true, recorded_now: false, already_recorded: true,
                          reference: had[0].reference });
    }
  }

  let building = r ? String(r.building ?? "").trim() : "";
  let unit = r ? unitOf(r.unit) : null;
  if (!building && String(args?.building ?? "").trim()) {
    const m = await matchBuilding(args?.building);
    if (m.status === "found") {
      building = String(m.building.address);
      unit = unitOf(args?.unit);
    } else if (m.status === "need_number") {
      return { ok: true, recorded: false, building_found: false, reason: "need_number",
               street: m.street.street };
    } else if (m.status === "number_off_street") {
      return { ok: true, recorded: false, building_found: false, reason: "number_not_on_street",
               note: OTHER_ADDRESS };
    } else if (m.status === "ambiguous") {
      return { ok: true, recorded: false, building_found: false, reason: "ambiguous",
               candidates: m.candidates.map((b: any) => b.address).slice(0, 5) };
    } else if (m.status === "street_unknown"
               && (/\d/.test(String(args?.building)) || latinStreet(String(args?.building)))) {
      // As on WhatsApp: a street with no number anywhere was not an address
      // (the model's own placeholder), and is asked for below as need_building.
      return { ok: true, recorded: false, building_found: false, reason: "street_unknown",
               ...(latinStreet(String(args?.building)) ? { hint: LATIN_HINT } : { note: OTHER_ADDRESS }) };
    }
  }

  const name = (r ? reporterNameOf(r.full_name) : null) ?? reporterNameOf(args?.reporter_name);
  const phone = callPhone ?? typedPhoneOf(args?.reporter_phone);
  const missing = ticketGate({
    channel: "voice", dialled: false, enforced: new Set(["voice"]),
    name, nameDeclined: flagOf(args?.name_declined),
    phone, phoneDeclined: flagOf(args?.phone_declined),
  });
  if (missing) return { ok: true, recorded: false, reason: missing };
  if (!building) return { ok: true, recorded: false, reason: "need_building" };

  const { data, error } = await db.from("requests").insert({
    resident_id: r?.id ?? null,
    interaction_id: await interactionId(ctx),
    type: "other",
    description:
      "בקשה להוראת קבע. הדייר ביקש בשיחת טלפון להסדיר את התשלום החודשי " +
      "בהוראת קבע — יש ליצור איתו קשר להסדרה." + (said ? " מה שאמר: " + said : ""),
    building,
    unit,
    urgency: "normal",
    opened_via: channel(ctx),
    reported_by_phone: phone,
    reported_by_name: name,
    oxs_ref: STANDING_ORDER_REF,
  }).select("reference").single();
  if (error) return { ok: false, error: error.message };

  if (!isProbeCall(ctx.callId)) {
    const emailed = await standingOrderMail({
      reference: data.reference, name: name ?? "", phone: phone ?? "", building, unit: unit ?? "",
      said, channel: "voice",
    });
    console.log("standing order", data.reference, emailed ? "handed to the email" : "NOT emailed");
  }
  return withSpoken({ ok: true, recorded: true, recorded_now: true, reference: data.reference });
}

// saidTeamKnows() and its SAID_* shapes moved to ./teamnote.ts on 14 Dec, unchanged.

// phoneOf() and e164() moved to ./identity.ts on 22 Oct (feature 17), unchanged.

/**
 * The number a WhatsApp resident TYPES for the balance check: phoneOf(), plus a
 * foreign number written with its country code ("+63 917…", "0063 917…", or
 * 11-15 digits that are not Israeli), in the form `residents.phone` holds one:
 * "+" and the digits, as WhatsApp gives it. A foreign number in its local form
 * ("0917…") is not guessed at.
 *
 * 5 Oct (the owner: *"B make it type the number"*): the typed check stays, and
 * a foreign number now passes it. Assaf Clix, on the owner's +63 handset, could
 * never get his balance, even typing his number exactly: phoneOf() turned it
 * into null, and null reads as "not given". Only get_balance uses this; every
 * other caller of phoneOf() -- the voice agents, the ticket's reporter, the OXS
 * mirror's gate -- is unchanged.
 */
function typedPhoneOf(value: unknown): string | null {
  const own = phoneOf(value);
  if (own) return own;
  const raw = String(value ?? "").trim();
  const digits = raw.replace(/\D+/g, "");
  if (raw.startsWith("+") || digits.startsWith("00")) {
    const intl = digits.replace(/^00/, "");
    return /^[1-9]\d{7,14}$/.test(intl) ? "+" + intl : null;
  }
  return /^[1-9]\d{10,14}$/.test(digits) ? "+" + digits : null;
}

/**
 * Is this the name on the record — said by someone who knows it, not guessed?
 *
 * Compared as a set of words rather than as a string, because `יוסי כהן` and
 * `כהן יוסי` are the same person and an exact-string test would reject the
 * second. Two distinct words are the floor: a surname on its own is shared by
 * a whole family and half a building, and it is exactly what a neighbour would
 * try.
 *
 * Containment rather than equality, so a record carrying a middle name still
 * matches the two words its owner actually says. The looseness is bounded — a
 * stranger still has to produce words that are all on the record — and the
 * phone is the other half of the check.
 */
function sameName(stored: unknown, given: unknown): boolean {
  const words = (v: unknown) =>
    String(v ?? "")
      .replace(/["'`׳״]/g, "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  const on = new Set(words(stored));
  const said = new Set(words(given));
  if (on.size < 2 || said.size < 2) return false;
  return [...said].every((w) => on.has(w));
}

/**
 * requests.urgency has been constrained to these four since migration 001.
 *
 * The value used to be passed straight through, so an out-of-enum word was
 * caught by Postgres and came back as an English constraint message in the
 * middle of a Hebrew call — which the agent can neither read out nor act on.
 * `urgent` reached here that way on 8 Aug from the WhatsApp bot's own tool
 * schema. The synonyms below are the near-misses a model actually produces;
 * anything else lands on normal, because urgency is inferred rather than asked
 * for and a wrong-but-valid value costs less than a failed write.
 *
 * Deliberately not clamped to `low`: the failure that matters is an emergency
 * filed as routine, so unknown words go to the middle and not to the floor.
 */
function urgency(value: unknown): string {
  const v = String(value ?? "").trim().toLowerCase();
  const allowed = ["low", "normal", "high", "emergency"];
  if (allowed.includes(v)) return v;
  const synonyms: Record<string, string> = {
    urgent: "high",
    critical: "emergency",
    immediate: "emergency",
    routine: "normal",
    medium: "normal",
    "": "normal",
  };
  return synonyms[v] ?? "normal";
}

// ---------------------------------------------------------------------------
// What Homies sells (16 Sep 2026)
// ---------------------------------------------------------------------------
// Scraped from homies-management.co.il and curated; the catalogue and the raw
// pages are in docs/knowledge/services.md and docs/knowledge/site/.
//
// WHY IT IS A TOOL AND NOT PROMPT TEXT. Fifteen services with their
// frequencies is about 4k characters. Both agents are open by owner decision --
// identity, tools and words rules, nothing else -- and a catalogue pasted into
// either fence is a rulebook under another name, on top of roughly doubling the
// chat prompt. As a tool it costs a round trip only on the turns that ask, and
// it is edited without touching a prompt or an epoch.
//
// WHY IT LIVES IN THIS FILE RATHER THAN A MODULE. `supabase_functions.py`
// uploads `index.ts` and nothing else, so a second file would deploy as a
// missing import at runtime -- the failure would be invisible until a resident
// asked about gardening mid-call.
//
// WHAT IS DELIBERATELY ABSENT, and it matters more than what is here:
//   * Opening hours. The site puts Homies open on Friday, twice, in two
//     different sets of hours that disagree with each other, and both disagree
//     with the client's own 16 Aug facts. Hours are a fact the agents already
//     state; answering them from here would make the bot contradict itself.
//     See the open defect at the top of HANDOVER.md.
//   * "מענה 24/7", "מעל עשור", "15 שנה". Marketing copy, and the years
//     contradict each other across pages (5, 10 and 15). CONTEXT's rule: the
//     site is reference, the client's facts outrank it.
//   * The committee app, until 21 Dec: real on the site, unverified by us, and
//     a resident told an app exists that they cannot then find is worse off
//     than one told to ask the office. Homies verified it on 21 Dec (Yonatan on
//     Chatwoot conversation 258: the bot told a tenant "הומי'ז לא עובדת עם
//     אפליקציה", "מידע שגוי לחלוטין"; Or offered him the download link once his
//     details were in the system), so it is the `app` topic below.
// Prices are absent because the site quotes none: every page says "contact us
// for a tailored quote", which is what `notify_team` reason `quote` is for.

type Topic = { id: string; title: string; words: string[]; facts: string[] };

const SERVICES: Topic[] = [
  {
    id: "management",
    title: "ניהול ועד בית",
    words: ["ועד", "ניהול", "גבייה", "גביה", "תקציב", "כספים", "הנהלת חשבונות", "דוח", "דוחות", "מאזן", "קבלה", "קבלות"],
    facts: [
      "בונים לבניין תקציב שנתי מותאם למבנה ולמערכות שבו.",
      "גובים את דמי הוועד מהדיירים, ושולחים קבלה דיגיטלית לכל מי ששילם.",
      // 9 Dec 2026 (Homies on WhatsApp chat #186): only a credit card or a bank transfer to the committee's account;
      // the WhatsApp bot says so from epoch 123, and the phone line reads this list too.
      "את דמי הוועד משלמים רק בשתי דרכים: בכרטיס אשראי, בקישור התשלום האישי, או בהעברה בנקאית לחשבון הבנק של ועד הבית. לא בביט, לא בפייבוקס, לא במזומן ולא בשיקים. הוראת קבע מהבנק מסדירים עם נציג מצוות הגבייה.",
      "אחת לשבוע עושים התאמות בנק, רושמים הוצאות ומעדכנים את דוח המאזן.",
      "מול ספקים חיצוניים הומי'ז מתנהלת, ולא הדיירים.",
    ],
  },
  {
    id: "super",
    title: "אב בית",
    words: ["אב בית", "אבבית", "אב הבית", "טכנאי הבניין", "נציג בבניין"],
    facts: [
      "לכל בניין בניהול הומי'ז מוצמד אב בית, בעל רקע טכני, שמגיע בתדירות שסוכמה עם הבניין.",
      "בביקור הוא בודק את התאורה בבניין ואת המערכות, ומכוון את שעוני החשמל.",
      "הוא מטפל בתקלות ובפניות של דיירים, ומפקח על עבודת אנשי הניקיון מול המפרט שסוכם.",
      "תיקונים קטנים שהוא עושה: החלפת נורות וגופי תאורה, כיוון ותיקון דלתות, החלפת ידיות וצילינדרים, ניקוי תעלות מרזבים.",
      "לפני מעבר דירה בבניין הוא דואג למגן את המעלית.",
    ],
  },
  {
    id: "inspections",
    title: "ביקורות שוטפות",
    words: ["ביקורת", "ביקורות", "בדיקה תקופתית", "בדיקות תקופתיות"],
    facts: [
      "יש ביקורות שבועיות, חודשיות, רבעוניות ושנתיות, לפי סוג המערכת.",
      "חלק מהביקורת הוא הפעלה מבוקרת של מערכות כדי שלא יישבתו: הנעת הגנרטור, הפעלת המפוחים בחניון, הפעלת המשאבות הטבולות בקיץ, ופתיחת הבורות לפני עונת הגשמים.",
    ],
  },
  {
    id: "generator",
    title: "תחזוקת גנרטורים",
    words: ["גנרטור", "גנרטורים", "חשמל חירום", "גיבוי חשמל"],
    facts: [
      "אב הבית מניע את הגנרטור לכעשר דקות, לפחות פעם בחודש, ובודק שמן, סולר ומים.",
      "אחת לשנה מגיע טכנאי מוסמך לטיפול מקיף לפי הנחיות היצרן.",
      "הגנרטור הוא מה שמחזיק את מערכות החירום: המשאבות, המפוחים וגילוי האש.",
    ],
  },
  {
    id: "fire",
    title: "רכזת גילוי אש",
    words: ["גילוי אש", "רכזת", "אש", "שריפה", "גלאי", "גלאי עשן", "כיבוי אש", "ספרינקלר"],
    facts: [
      "המערכת כוללת אמצעי זיהוי, לחצנים וגלאי עשן, ואמצעי התראה, צופרים והקלטה.",
      "אב הבית בודק אותה מדי חודש; אחת לשנה מגיעה ביקורת של בעל מקצוע מוסמך.",
      "את תדירות הביקורת קובעת רשות הכבאות וההצלה לפי מאפייני המבנה ורמת הסיכון.",
      "האישורים נשלחים לרשות הכבאות ולחברת הביטוח ונשמרים בתיק הבניין.",
      "כשיש חשד לתקלה בודקים מיד ולא מחכים לביקורת הבאה.",
    ],
  },
  {
    id: "fans",
    title: "מפוחים לשחרור עשן",
    words: ["מפוח", "מפוחים", "עשן", "שחרור עשן", "אוורור חניון"],
    facts: [
      "המפוחים נמצאים בדרך כלל בחניון התת קרקעי, ונכנסים לפעולה מרכזת גילוי האש או מחיישני חמצן בחניון.",
      "אב הבית בודק אותם אחת לחודש; אחת לשנה מגיעה ביקורת של מהנדס מוסמך שמנפיק אישור תקינות.",
      "האישור נשלח לוועד הבית ונשמר בתיק הבניין. התקן הרלוונטי הוא תקן ישראלי אלף ואחת.",
    ],
  },
  {
    id: "pumps",
    title: "משאבות מים וחיטוי מאגר",
    words: ["משאבה", "משאבות", "לחץ מים", "מאגר", "חיטוי", "הצפה", "מוצף", "טבולה", "טבולות"],
    facts: [
      "בבניין יש שלושה סוגי משאבות: להגברת לחץ המים בקומות הגבוהות, למערכת כיבוי האש, ומשאבות טבולות שמנקזות מי גשמים.",
      "אב הבית בודק שהמשאבה עובדת, לא מתחממת ושאין אוויר במים.",
      "בחורף הוא מוודא שהמצופים משוחררים ושהבור לא חסום; בקיץ הוא מפעיל את המשאבות הטבולות כדי שלא ייפגעו מחוסר שימוש.",
      "חיטוי מאגר מי השתייה נעשה אחת לשנה, על ידי בעל מקצוע מוסמך, כפי שתקנות משרד הבריאות מחייבות. האישור נשלח לוועד ונשמר בתיק הבניין.",
    ],
  },
  {
    id: "cleaning",
    title: "ניקיון הבניין",
    words: ["ניקיון", "נקיון", "מנקה", "מנקים", "חדר אשפה", "פחים", "חדר מדרגות", "לובי", "תיבות דואר"],
    facts: [
      "לכל בניין מוצמד מנקה קבוע. אם הוא לא יכול להגיע, נשלח מחליף באותו יום עם תדריך על מה שצריך.",
      "מה שמנקים בדרך כלל: חדר האשפה כולל שטיפת הפחים, חדר המדרגות, המעלית, ארונות החשמל, דלתות ומעברים ברכוש המשותף, תיבות הדואר והוויטרינות.",
      "המפרט והתדירות נקבעים מול הבניין; אין מספר פעמים אחיד לכל הבניינים.",
      "בבניינים חדשים נכללת גם שטיפת החניון במים בלחץ.",
      "אב הבית מפקח על עבודת הניקיון מול המפרט שסוכם.",
    ],
  },
  {
    id: "parking",
    title: "ניקיון חניונים",
    words: ["חניון", "חניונים", "שטיפת חניון", "כתמי שמן", "אפוקסי"],
    facts: [
      "הניקיון נעשה במכונת שטיפה ייעודית, ובגיבוי מכונת לחץ מים גבוה, על משטחי אפוקסי או בטון מוחלק.",
      "זה מסיר כתמי שמן, סולר, בוץ, פיח ועשן.",
      "ההמלצה היא ניקיון יסודי פעם או פעמיים בשנה, והמועד מתואם עם הבניין.",
    ],
  },
  {
    id: "pest",
    title: "הדברה",
    words: ["הדברה", "מדביר", "גוקים", "גו'קים", "נמלים", "מזיקים", "עכברים", "חולדות", "צרעות", "מקקים"],
    facts: [
      "ההדברה עונתית ומקיפה את כל הבניין: לובי, חניונים, קומות המגורים, חדרי מדרגות, ארונות, ופתחי ביוב וניקוז.",
      "מודיעים לדיירים ולוועד לפחות שבוע מראש, עם הנחיות למה לעשות לפני ההדברה ודגשי בטיחות אחריה.",
      "אחרי ההדברה יש אישור ואחריות לשנים עשר חודשים. האישור נשמר בתיק הבניין.",
      "גם מקרים נקודתיים כמו קן צרעות או חולדות בחדר האשפה מטופלים.",
    ],
  },
  {
    id: "garden",
    title: "גינון",
    words: ["גינון", "גינה", "גנן", "עצים", "דשא", "השקיה"],
    facts: [
      "צוות הגננים עובד לצד צוות הניקיון ברוב הבניינים שהומי'ז מנהלת.",
      "אופי הגינון נקבע מול הבניין; מה שמובטח זה גינה מטופחת שמקבלת את הטיפולים שלה בזמן.",
    ],
  },
  {
    id: "renovation",
    title: "שיפוצים",
    words: ["שיפוץ", "שיפוצים", "לשפץ", "ריצוף", "צביעה", "גבס", "איטום"],
    facts: [
      "הומי'ז מבצעת שיפוצים לדירות ולבתים פרטיים: ריצוף, צבע, אינסטלציה, חשמל, עבודות איטום ועבודות גבס.",
      "זה לא חלק מדמי ועד הבית. מי שמתעניין מקבל הצעת מחיר, וזה נרשם לצוות.",
    ],
  },
  {
    id: "property",
    title: "ניהול נכסים לבעלי דירות",
    words: ["ניהול נכס", "ניהול נכסים", "בעל דירה", "להשכיר", "שוכר", "שוכרים", "חוזה שכירות", "משכיר"],
    facts: [
      "שירות לבעלי דירות, לא לדיירי הבניין: איתור ובדיקת שוכרים, הכנת חוזה, טיפול בתקלות בנכס ודוחות קבועים לבעלים.",
      "מי ששואל על זה הוא בדרך כלל בעל נכס, וזה נרשם לצוות כדי שיחזרו אליו.",
    ],
  },
  {
    id: "shortterm",
    title: "ניהול דירות לתקופות קצרות",
    words: ["איירbnb", "airbnb", "booking", "טווח קצר", "תקופות קצרות", "נופש", "תיירים"],
    facts: [
      "הומי'ז מנהלת דירות להשכרה קצרה בפלטפורמות כמו Airbnb ו-Booking: פתיחת הפרופיל, יומן ההזמנות, כניסה ויציאה של אורחים, הכנת הדירה ותחזוקה שוטפת.",
      "גם זה שירות לבעלי נכסים, ונרשם לצוות.",
    ],
  },
  {
    id: "areas",
    title: "איפה הומי'ז פועלת",
    words: ["איפה אתם", "אזורים", "ערים", "רמת גן", "תל אביב", "הרצליה", "רמת השרון", "גבעתיים", "מרכז הארץ"],
    facts: [
      "הומי'ז מנהלת בניינים במרכז הארץ, בין השאר ברמת גן, תל אביב, גבעתיים, הרצליה ורמת השרון.",
      "אילו בניינים בדיוק בניהול הומי'ז אתה לא יודע, ואת זה בודקים מול הצוות או לפי הכתובת כשפותחים קריאה.",
    ],
  },
  // 21 Dec (Homies: Yonatan on #258; Or's reply there): the tenant asked to download the app, get_service_info
  // found no topic, and the bot said Homies has no app. What a tenant is told is Or's: there is one, and its link
  // comes once his details are in our system. No actor in the facts, so neither agent promises who sends it. Not a
  // service, so the overview's list leaves it out. "app" alone is not a keyword: hasWord would find it in "happy".
  {
    id: "app",
    title: "האפליקציה לדיירים",
    words: ["אפליקצי", "אפליקיישן", "אפלקציה", "the app", "an app", "your app", "mobile app", "application"],
    facts: [
      "להומי'ז יש אפליקציה לדיירים.",
      "את הקישור להורדת האפליקציה מקבל דייר שהפרטים שלו מעודכנים אצלנו במערכת.",
    ],
  },
];

/**
 * Homies in general, for a question that names no one service (26 Nov; WhatsApp,
 * then the phone line the same day on the owner's "apply the overview fix to the
 * phone line as well").
 *
 * The owner's Grok run asked "אני די חדש בבניין, מה זה בעצם הומי'ז? מה אתם
 * עושים בדיוק?". The model looked up "מה הומי'ז עושה", no topic matched, and
 * found:false sent the tenant to the office for the most basic question there
 * is. This is the answer instead: what Homies is, in Homies' own words (the
 * prompts' first line since 26 Nov), and its services by name, built from
 * SERVICES so the list cannot drift from the catalogue. Never matched by
 * findTopics; get_service_info hands it over when nothing else matched.
 */
const OVERVIEW: Topic = {
  id: "overview",
  title: "הומי'ז",
  words: [],
  facts: [
    "הומי'ז היא חברה לניהול ואחזקת בניינים.",
    "השירותים שלה: " + SERVICES.filter((t) => t.id !== "areas" && t.id !== "app").map((t) => t.title).join(", ") + ".",
    ...(SERVICES.find((t) => t.id === "areas")?.facts.slice(0, 1) ?? []),
  ],
};

/**
 * Which topics a question is about.
 *
 * Substring matching, not token equality, and that is the whole trick: Hebrew
 * glues one-letter prepositions and the definite article onto the next word, so
 * a resident writes "בהדברה" or "והגינון" and a tokeniser sees a word that is
 * in no list. The same shape that made the pronunciation guard work in
 * scripts/voice_guard.py.
 *
 * Scored by the LONGEST keyword that matched, not the count: "מים" appears in
 * half the entries and "מאגר מים" in one, and the specific phrase is the
 * evidence. Ties keep declaration order.
 */
function keyForm(v: string): string {
  // The definite article, dropped wherever a word starts. Hebrew puts it INSIDE
  // a two-word phrase -- אב בית is said אב הבית, מאגר מים is said מאגר המים --
  // so a keyword written the dictionary way matches neither. Applied to both
  // sides, so it is a comparison form and not a guess about meaning: הדברה and
  // דברה both reduce to דברה, and only ever meet each other.
  return (" " + v.toLowerCase() + " ").replace(/ ה/g, " ");
}

/** Does `hay` contain `needle` as a word rather than as letters inside one? */
function hasWord(hay: string, needle: string): boolean {
  let from = 0;
  for (;;) {
    const i = hay.indexOf(needle, from);
    if (i < 0) return false;
    // Short keywords only. אש is a word and it is also the first two letters of
    // אשפה, which put "fire" on every question about the bin room. A Hebrew
    // letter straight after a 2-3 character keyword means a different word.
    // Longer keywords keep plain containment: Hebrew glues prefixes, and
    // בהדברה must still match הדברה.
    if (needle.length > 3 || !/[֐-׿]/.test(hay[i + needle.length] ?? " ")) return true;
    from = i + 1;
  }
}

function findTopics(query: unknown, limit = 3): Topic[] {
  const q = keyForm(norm(query));
  if (!q.trim()) return [];
  const scored: { topic: Topic; score: number }[] = [];
  for (const topic of SERVICES) {
    let best = 0;
    for (const w of topic.words) {
      const word = keyForm(w).trim();
      if (word && hasWord(q, word) && word.length > best) best = word.length;
    }
    if (best) scored.push({ topic, score: best });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.topic);
}


// ---------------------------------------------------------------------------
// The payment link, minted once and delivered (17 Sep chat, 20 Sep voice)
// ---------------------------------------------------------------------------

type LinkHit =
  | { ok: true; link: string; apartmentId: string; payerId: string | null; reused: boolean }
  | { ok: false; reason: "apartment_unknown" | "several_apartments" | "no_active_payer" | "unavailable" };

/**
 * One resident's OXS payment link for one apartment. Shared by the chat tool
 * (get_payment_link) and the debt call (send_payment_link), so the two cannot
 * drift: residents.building == buildings.address by construction (016), the
 * apartment by number within it (017: not unique, so exactly one hit or
 * nothing), then the newest stored link for that pair ON ANY CHANNEL -- a link
 * the chat bot handed over yesterday is the one the call sends today -- and only
 * then OXS. Every link of an apartment opens the same debt; they differ only in
 * which payer is identified, so our record for this resident is preferred, then
 * the main payer. The response body is never logged: a 200 body is a list of
 * links.
 */
async function oxsLinkFor(
  r: { id: string; building: string | null; oxs_ref: string | null },
  unit: string,
  chargeIds: string[] = [],
): Promise<LinkHit> {
  const { data: b } = await db.from("buildings").select("id").eq("address", r.building ?? "").maybeSingle();
  let apartmentId: string | null = null;
  if (b && unit) {
    const { data: flats } = await db.from("apartments").select("id,number").eq("building_id", b.id);
    const hits = (flats ?? []).filter((f: any) => String(f.number ?? "").trim() === unit);
    if (hits.length === 1) apartmentId = String(hits[0].id);
  }
  // 3 Dec (Homies' report on a test debt call): the flat was opened in OXS six
  // minutes before the call, and our copy of buildings and flats is refreshed
  // twice a day, so the link was refused as apartment_unknown although the
  // call's own debt rows named the flat. A debt call's charges carry the flat's
  // OXS id (044's apartment_ref, written by the debt sync at the press), so
  // when our copy has no single flat by that number the link is asked for by
  // that id. The chat bot passes no charges and is unchanged.
  if (!apartmentId && chargeIds.length) apartmentId = await apartmentOfCharges(chargeIds);
  if (!apartmentId) return { ok: false, reason: "apartment_unknown" };

  const { data: prior } = await db.from("payment_links").select("link,payer_id")
    .eq("resident_id", r.id).eq("apartment_id", apartmentId).not("link", "is", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (prior?.link) {
    return { ok: true, link: String(prior.link), apartmentId, payerId: prior.payer_id ? String(prior.payer_id) : null, reused: true };
  }

  const key = Deno.env.get("OXS_KEY_DEBTS") ?? "";
  if (!key) {
    console.warn("payment link OFF: OXS_KEY_DEBTS unset");
    return { ok: false, reason: "unavailable" };
  }
  let res: Response;
  let d: any = null;
  try {
    res = await fetch(`https://api.oxs.co.il/api/external/v1/apartments/${apartmentId}/payment-link`, {
      headers: { "x-api-key": key, "user-agent": "homies-debt-tools/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    d = await res.json().catch(() => null);
  } catch (e) {
    console.error("payment link fetch failed", apartmentId, String(e).slice(0, 120));
    return { ok: false, reason: "unavailable" };
  }
  // 409: this payer pays for several flats in the building (PDF §6.2).
  if (res.status === 409) return { ok: false, reason: "several_apartments" };
  if (res.status !== 200 || d?.status !== 1) {
    // Status, apartment id and OXS's error STRING only -- never the body. 429 lands
    // here too, with no retry inside the turn.
    console.error("payment link refused", res.status, apartmentId, String(d?.error ?? "").slice(0, 120));
    return { ok: false, reason: "unavailable" };
  }
  const links: any[] = Array.isArray(d?.data?.links) ? d.data.links : [];
  if (!links.length) return { ok: false, reason: "no_active_payer" };
  // A flat found by its id alone, in a building our copy does not hold yet, has
  // nothing to be compared with; the id came from OXS's own debt for this call.
  if (b && d.data?.buildingId && String(d.data.buildingId) !== String(b.id)) {
    console.error("payment link building mismatch", apartmentId);
    return { ok: false, reason: "apartment_unknown" };
  }
  const pick = links.find((l) => r.oxs_ref && String(l?.payerId) === String(r.oxs_ref))
    ?? links.find((l) => l?.isMain)
    ?? (links.length === 1 ? links[0] : null);
  if (!pick?.link) return { ok: false, reason: "unavailable" };
  return { ok: true, link: String(pick.link), apartmentId, payerId: pick.payerId ? String(pick.payerId) : null, reused: false };
}

/** The one OXS flat id these charges carry (044's apartment_ref); null when none or several. */
async function apartmentOfCharges(chargeIds: string[]): Promise<string | null> {
  const { data, error } = await db.from("charges").select("apartment_ref").in("id", chargeIds);
  if (error) {
    console.error("charges apartment_ref read failed", error.message);
    return null;
  }
  const refs = [...new Set((data ?? []).map((c: any) => String(c.apartment_ref ?? "").trim()).filter(Boolean))];
  return refs.length === 1 ? refs[0] : null;
}

/** "יולי 2026", oldest first, each month once. */
function monthsHe(periods: (string | null)[]): string[] {
  const out: string[] = [];
  for (const p of [...periods].sort()) {
    const m = String(p ?? "").match(/^(\d{4})-(\d{2})/);
    if (!m) continue;
    const s = `${MONTHS_HE[Number(m[2]) - 1]} ${m[1]}`;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * The one line above the link, written by the chat bot's model from facts. No
 * fixed text anywhere: the model writes it each time, and if the model is slow
 * or away the message is the link alone rather than a stock sentence. URLs and
 * markdown are stripped from whatever comes back; the link is appended by code.
 * 2 Dec: Gemini 3.1 Pro, then GPT-6.1 Terra when it misses (LINE_MODELS in
 * paylink.ts); 2.5 Flash, used until then, is no longer served by OpenRouter.
 */
async function whatsappLine(f: {
  first_name: string; building: string; unit: string; months: string[]; amount: number;
}): Promise<string> {
  const key = Deno.env.get("OPENROUTER_API_KEY") ?? "";
  if (!key) return "";
  const system =
    "אתה מיכאל מהצוות של הומי'ז, חברת ניהול בתים משותפים. אתה כותב לדייר הודעת וואטסאפ " +
    "אחת, מיד אחרי שיחת טלפון שבה הסכים לשלם את ועד הבית דרך קישור. עד שני משפטים, " +
    "בלשון רבים, בלי markdown, בלי אימוג'י, בלי קישור (המערכת מצרפת את הקישור מתחת " +
    "להודעה שלך), ובלי לחזור על מה שכבר נאמר בשיחה. תזכיר את הבניין והדירה, את החודשים " +
    "ואת הסכום בשקלים כפי שנמסרו לך, ושהקישור שלמטה הוא שלהם. אין נוסח קבוע: במילים שלך.";
  const user = `שם פרטי: ${f.first_name}\nבניין: ${f.building}\nדירה: ${f.unit}\n` +
    `חודשים: ${f.months.join(", ")}\nסכום: ${f.amount} שקלים`;
  const got = await writeLine(fetch, key, system, user);
  // Which model wrote it and how each try ended; never the text.
  if (got.model) console.log("whatsapp line written by", got.model, "|", got.tried.join(" > "));
  else console.warn("whatsapp line: no model answered, the link goes alone |", got.tried.join(" > "));
  return got.text;
}

type Delivery = { sent: true; conversationId: number } | { sent: false; reason: string; conversationId?: number };

/** The inbox's APPROVED templates, by name. One call; the caller decides when. */
type Synced = { namespace: string; body: string; category: string; language: string };
async function syncedTemplates(admin: string): Promise<Record<string, Synced>> {
  const ib = await cw(admin, "GET", `/inboxes/${WA_INBOX_ID}`);
  const out: Record<string, Synced> = {};
  for (const t of (ib.j?.message_templates ?? [])) {
    if (String(t?.status ?? "").toUpperCase() !== "APPROVED") continue;
    const body = (t?.components ?? []).find((c: any) => c?.type === "BODY")?.text ?? "";
    out[String(t.name)] = {
      namespace: String(t.namespace ?? ""), body,
      category: String(t.category ?? "UTILITY"), language: String(t.language ?? "he"),
    };
  }
  return out;
}

/**
 * One Meta template into an existing conversation, and the truth about whether
 * Meta took it. Chatwoot sends a template when the message carries
 * `template_params`; `content` is the filled-in text for the inbox's own
 * record. The BOT token posts, so the chat workflow sees `agent_bot`. Meta's
 * refusal arrives asynchronously, so the message is read back after 1.5 s --
 * the same shape `whatsappDeliver` uses for free text.
 *
 * Extracted from `send_ticket_notices` on 23 Sep when the debt call's payment
 * link needed the same thing. Nothing here logs the text or a link: a template
 * parameter can BE the link (`payment_link_he`), so the reason is logged and
 * the params never are.
 */
async function sendTemplate(
  admin: string, bot: string, convId: number, name: string,
  t: Synced, params: Record<string, string>,
): Promise<{ sent: true; messageId: number } | { sent: false; reason: string }> {
  const content = t.body.replace(/\{\{(\d+)\}\}/g, (_m, k) => params[k] ?? "");
  const m = await cw(bot, "POST", `/conversations/${convId}/messages`, {
    content, message_type: "outgoing", private: false,
    template_params: { name, category: t.category, language: t.language,
      namespace: t.namespace, processed_params: params },
  });
  const msgId = m.j?.id ?? null;
  if (m.status >= 300 || !msgId) return { sent: false, reason: "post_refused_" + m.status };
  await new Promise((r) => setTimeout(r, 1500));
  const back = await cw(admin, "GET", `/conversations/${convId}/messages`);
  const mine = (back.j?.payload ?? []).find((x: any) => x?.id === msgId);
  if (String(mine?.status ?? "") === "failed") {
    return { sent: false, reason: String(mine?.content_attributes?.external_error ?? "meta_failed").slice(0, 200) };
  }
  return { sent: true, messageId: msgId };
}

/**
 * A WhatsApp message to a resident, through Chatwoot, the way the chat bot's
 * own replies go: the ADMIN token finds or creates the contact and the
 * conversation in the WhatsApp inbox (the shape the voice team-note workflow
 * proved), and the BOT token posts the message -- so the WhatsApp workflow sees
 * an outgoing message from `agent_bot` and neither answers it nor treats it as
 * a human takeover (a message from a user would). Meta accepts free-form text
 * only inside 24 hours of the resident's last message; Chatwoot learns that
 * asynchronously and marks the message `failed`, so the status is read back
 * after a moment and reported as `outside_window` -- with the conversation id,
 * because the caller's answer to that is a template into the same
 * conversation (`send_payment_link`, 23 Sep; `sendTemplate` above).
 * Nothing here logs the text or the link: status, ids, last digits.
 */
/** One Chatwoot call: the token decides who is speaking (admin or the bot). */
async function cw(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(CHATWOOT + path, {
    method,
    headers: { api_access_token: token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  return { status: res.status, j: await res.json().catch(() => null) as any };
}

/**
 * The resident's conversation in the WhatsApp inbox: the contact by phone
 * (found or created), then the newest conversation of theirs in inbox 1, or a
 * new one. Admin token throughout -- reading and creating are the desk's
 * business; what gets SAID goes through the bot token in the callers. The
 * conversation-create branch is untested until a resident with no
 * conversation is reached (20 Sep). With `create` false (3 Dec, the phone
 * hand-over for a number that may not be on WhatsApp) nothing is created:
 * only a contact and a chat that already exist are found.
 */
async function chatwootConversationFor(
  admin: string, toE164: string, name: string, create = true,
): Promise<{ ok: true; convId: number } | { ok: false; reason: "no_contact" | "no_conversation" }> {
  const digits = toE164.replace(/\D+/g, "");
  const last4 = digits.slice(-4);
  let contactId: number | null = null;
  const s = await cw(admin, "GET", "/contacts/search?q=" + encodeURIComponent(toE164));
  const found = (s.j?.payload ?? []).find((c: any) => String(c?.phone_number ?? "").replace(/\D+/g, "") === digits);
  if (found) contactId = found.id;
  else if (!create) return { ok: false, reason: "no_contact" };
  else {
    const c = await cw(admin, "POST", "/contacts", { inbox_id: WA_INBOX_ID, name, phone_number: toE164 });
    contactId = c.j?.payload?.contact?.id ?? c.j?.id ?? null;
    if (!contactId) {
      console.error("whatsapp delivery: no contact", c.status, last4);
      return { ok: false, reason: "no_contact" };
    }
  }
  const cv = await cw(admin, "GET", `/contacts/${contactId}/conversations`);
  const convs = (cv.j?.payload ?? []).filter((x: any) => x?.inbox_id === WA_INBOX_ID);
  convs.sort((a: any, b: any) => (b?.id ?? 0) - (a?.id ?? 0));
  let convId: number | null = convs[0]?.id ?? null;
  if (!convId && !create) return { ok: false, reason: "no_conversation" };
  if (!convId) {
    const nc = await cw(admin, "POST", "/conversations",
      { inbox_id: WA_INBOX_ID, contact_id: contactId, source_id: digits, status: "open" });
    convId = nc.j?.id ?? null;
    if (!convId) {
      console.error("whatsapp delivery: no conversation", nc.status, last4);
      return { ok: false, reason: "no_conversation" };
    }
  }
  return { ok: true, convId };
}

async function whatsappDeliver(
  toE164: string, name: string, text: string | (() => Promise<string>),
): Promise<Delivery> {
  const admin = Deno.env.get("CHATWOOT_API_TOKEN") ?? "";
  const bot = Deno.env.get("CHATWOOT_BOT_TOKEN") ?? "";
  if (!admin || !bot) {
    console.warn("whatsapp delivery OFF: CHATWOOT_API_TOKEN / CHATWOOT_BOT_TOKEN unset");
    return { sent: false, reason: "unavailable" };
  }
  const last4 = toE164.replace(/\D+/g, "").slice(-4);
  try {
    const conv = await chatwootConversationFor(admin, toE164, name);
    if (!conv.ok) return { sent: false, reason: conv.reason };
    const convId = conv.convId;
    // 26 Nov: ask Chatwoot whether the 24-hour window is open before writing anything
    // (paylink.ts, freeTextAllowed). Shut, the template goes straight away: no failed
    // message in the conversation, no 1.5 s wait, and no model line nobody sees.
    // A read that fails or times out keeps the old way: free text, then the template after a refusal.
    let shut = false;
    try {
      const meta = await cw(admin, "GET", `/conversations/${convId}`);
      shut = meta.status < 300 && !freeTextAllowed(meta.j);
    } catch {
      shut = false;
    }
    if (shut) {
      console.log("whatsapp delivery: window shut, template next", convId, last4);
      return { sent: false, reason: "outside_window", conversationId: convId };
    }
    const body = typeof text === "function" ? await text() : text;
    const m = await cw(bot, "POST", `/conversations/${convId}/messages`,
      { content: body, message_type: "outgoing", private: false });
    const msgId = m.j?.id ?? null;
    if (m.status >= 300 || !msgId) {
      console.error("whatsapp delivery: post refused", m.status, convId);
      return { sent: false, reason: "not_sent" };
    }
    await new Promise((r) => setTimeout(r, 1500));
    const back = await cw(admin, "GET", `/conversations/${convId}/messages`);
    const mine = (back.j?.payload ?? []).find((x: any) => x?.id === msgId);
    if (String(mine?.status ?? "") === "failed") {
      console.error("whatsapp delivery: failed", convId,
        String(mine?.content_attributes?.external_error ?? "").slice(0, 80));
      // The conversation rides along: the caller may want to try a template
      // into the same conversation, and looking the contact up again would be
      // three more Chatwoot calls while the resident is on the line.
      return { sent: false, reason: "outside_window", conversationId: convId };
    }
    console.log("whatsapp delivery: sent", convId, last4);
    return { sent: true, conversationId: convId };
  } catch (e) {
    console.error("whatsapp delivery: error", String(e).slice(0, 120));
    return { sent: false, reason: "unavailable" };
  }
}

// ---------------------------------------------------------------------------
// WhatsApp through UChat (feature 21, 3 Nov evening)
// ---------------------------------------------------------------------------
// The owner counts the bot as moved to UChat, and asked for the rest to follow
// ("lets connect everything in the uchat?"). With WHATSAPP_VIA=uchat the debt
// call's link and the "done" notice leave from the UChat number, through
// UChat's API; unset or "chatwoot" keeps the Chatwoot path above. A setting, so
// going back is not a deploy.
//
// The same two moves as Chatwoot's: free text inside 24 hours of the resident's
// last message, a Meta template outside them. UChat accepts a message it cannot
// deliver, so delivery is read back: a message WhatsApp took carries WhatsApp's
// own id (`mid`, "wamid..."); one without it was refused (3 Nov). Everything is
// sent as the BOT: UChat pauses the bot for 30 minutes after an agent's message.
// The template must be in UChat's synced list, which follows the UChat number's
// own WhatsApp account (3 Nov: it held no templates yet), so a notice waits as
// `template_not_synced`, exactly as it does on Chatwoot.
const UCHAT_API = "https://www.uchat.com.au/api";
const viaUchat = () => (Deno.env.get("WHATSAPP_VIA") ?? "").trim().toLowerCase() === "uchat";

async function uc(method: string, path: string, body?: unknown) {
  const res = await fetch(UCHAT_API + path, {
    method,
    headers: {
      Authorization: "Bearer " + (Deno.env.get("UCHAT_API_KEY") ?? ""),
      "Content-Type": "application/json", Accept: "application/json",
      // UChat's Cloudflare refuses some default user agents (error 1010); curl's passes.
      "User-Agent": "curl/8.9.1",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  return { status: res.status, j: await res.json().catch(() => null) as any };
}

type UchatContact = { ns: string; id: number; lastIn: number };

/** The resident's contact on the UChat number, by phone; null if they never wrote to it. */
async function uchatContact(toE164: string): Promise<UchatContact | null> {
  const digits = toE164.replace(/\D+/g, "");
  const r = await uc("GET", "/subscriber/get-info-by-user-id?user_id=" + encodeURIComponent(digits));
  const s = r.j?.data;
  if (r.status >= 300 || !s?.user_ns) return null;
  // UChat writes "YYYY-MM-DD HH:MM:SS" in UTC; `last_interaction` is their last message.
  const t = Date.parse(String(s.last_interaction ?? "").replace(" ", "T") + "Z");
  return {
    ns: String(s.user_ns),
    id: Number(String(s.user_ns).match(/u(\d+)$/)?.[1] ?? 0),
    lastIn: Number.isFinite(t) ? t : 0,
  };
}

/**
 * Did WhatsApp take what we just sent? A bot message since `after` carries `mid`
 * when it did. 10 Nov: asked a few times and stopped at the first yes, where it
 * was one look after a fixed 2 s. On a debt call the tenant waits on the line
 * for this answer.
 */
async function uchatDelivered(ns: string, after: number): Promise<boolean> {
  return await pollUntil(async () => {
    const r = await uc("GET", "/subscriber/chat-messages?user_ns=" + encodeURIComponent(ns) + "&include_bot=1&limit=5");
    return (r.j?.data ?? []).some((m: any) =>
      m?.type !== "in" && Number(m?.ts ?? 0) >= after / 1000 - 5 && String(m?.mid ?? "").length > 0);
  }, DELIVERY_WAITS_MS);
}

/**
 * Free text to the tenant, inside their 24 hours. `known` is the contact when
 * the caller has already looked it up (null: they never wrote to the number),
 * so it is not looked up twice while someone waits on the line.
 */
async function uchatDeliver(toE164: string, text: string, known?: UchatContact | null): Promise<Delivery> {
  if (!Deno.env.get("UCHAT_API_KEY")) {
    console.warn("whatsapp delivery OFF: UCHAT_API_KEY unset");
    return { sent: false, reason: "unavailable" };
  }
  const last4 = toE164.replace(/\D+/g, "").slice(-4);
  try {
    const c = known !== undefined ? known : await uchatContact(toE164);
    // No contact: they never wrote to the number, so the window is shut.
    if (!c || !windowOpen(c.lastIn, Date.now())) {
      return { sent: false, reason: "outside_window", conversationId: c?.id ?? 0 };
    }
    const t0 = Date.now();
    const m = await uc("POST", "/subscriber/send-content", { user_ns: c.ns, send_as_agent: 0,
      data: { version: "v1", content: { messages: [{ type: "text", text }] } } });
    if (m.status >= 300 || m.j?.status === "error") {
      console.error("whatsapp delivery (uchat): post refused", m.status, last4);
      return { sent: false, reason: "not_sent" };
    }
    if (!(await uchatDelivered(c.ns, t0))) {
      console.error("whatsapp delivery (uchat): no WhatsApp id", c.id, last4);
      return { sent: false, reason: "outside_window", conversationId: c.id };
    }
    console.log("whatsapp delivery (uchat): sent", c.id, last4);
    return { sent: true, conversationId: c.id };
  } catch (e) {
    console.error("whatsapp delivery (uchat): error", String(e).slice(0, 120));
    return { sent: false, reason: "unavailable" };
  }
}

/**
 * send_ticket_notices with WHATSAPP_VIA=uchat: the same outbox, the same rules
 * (a test prefix is skipped, a template UChat has not synced leaves the row
 * pending, a refusal marks it failed with the reason), sent from the UChat
 * number. `conversation_id` holds the UChat contact's number.
 */
// The column is a 32-bit integer (036); UChat's contact numbers are 10 digits
// and still under the limit on 3 Nov. One past it is left blank, not a failed write.
const asInt = (n?: number) => (n && n > 0 && n <= 2147483647 ? n : null);

async function ticketNoticesViaUchat(args: any) {
  if (!Deno.env.get("UCHAT_API_KEY")) return { ok: false, error: "uchat key unset" };
  const limit = Math.min(Math.max(Number(args?.limit) || 20, 1), 100);
  const { data: rows, error } = await db.from("ticket_notices")
    .select("id,phone,template,params,attempts")
    .eq("status", "pending").lt("attempts", 5)
    .order("created_at", { ascending: true }).limit(limit);
  if (error) return { ok: false, error: error.message };
  const out = { ok: true, via: "uchat", sent: 0, failed: 0, skipped: 0, waiting: 0 };
  if (!rows?.length) return out;
  const synced = await uchatTemplates();
  for (const n of rows) {
    const last4 = String(n.phone).replace(/\D+/g, "").slice(-4);
    const mark = (patch: Record<string, unknown>) => db.from("ticket_notices").update(patch).eq("id", n.id);
    if (TEST_PREFIXES.some((p) => String(n.phone).startsWith(p))) {
      await mark({ status: "skipped", error: "test_number" });
      out.skipped++;
      continue;
    }
    const t = synced[String(n.template)];
    if (!t) {
      await mark({ error: "template_not_synced" });
      out.waiting++;
      continue;
    }
    try {
      const r = await uchatTemplate(String(n.phone), String(n.template), t, n.params ?? {});
      if (!r.sent) {
        await mark({ status: "failed", error: r.reason, attempts: n.attempts + 1, conversation_id: asInt(r.contactId) });
        console.error("ticket notice failed (uchat)", last4, r.reason.slice(0, 80));
        out.failed++;
        continue;
      }
      await mark({ status: "sent", error: null, attempts: n.attempts + 1, conversation_id: asInt(r.contactId),
                   sent_at: new Date().toISOString() });
      console.log("ticket notice sent (uchat)", r.contactId, last4);
      out.sent++;
    } catch (e) {
      await mark({ status: "failed", error: String(e).slice(0, 200), attempts: n.attempts + 1 });
      out.failed++;
    }
  }
  return out;
}

/** UChat's synced copies of the Meta templates, by name. One call; the caller decides when. */
type UchatTemplate = { namespace: string; lang: string };
async function uchatTemplates(): Promise<Record<string, UchatTemplate>> {
  const r = await uc("POST", "/whatsapp-template/list?limit=100");
  const out: Record<string, UchatTemplate> = {};
  for (const t of (r.j?.data ?? [])) {
    if (!t?.name) continue;
    const status = String(t.status ?? "APPROVED").toUpperCase();
    if (status !== "APPROVED") continue;
    out[String(t.name)] = { namespace: String(t.namespace ?? ""), lang: String(t.lang ?? t.language ?? "he") };
  }
  return out;
}

/**
 * One template to a phone through UChat, which makes the contact when there is
 * none (a template needs no earlier message). Params are Chatwoot's
 * {"1": ..., "2": ...}, the body's numbered places, as UChat's BODY_{{n}}.
 * Never logs a param: one can BE the payment link.
 */
async function uchatTemplate(
  toE164: string, name: string, t: UchatTemplate, params: Record<string, string>,
  known?: UchatContact | null,
): Promise<{ sent: true; contactId: number } | { sent: false; reason: string; contactId?: number }> {
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) p[`BODY_{{${k}}}`] = String(v);
  const t0 = Date.now();
  const r = await uc("POST", "/subscriber/send-whatsapp-template-by-user-id", {
    user_id: toE164.replace(/\D+/g, ""), create_if_not_found: "yes",
    content: { namespace: t.namespace, name, lang: t.lang, params: p },
  });
  if (r.status >= 300 || r.j?.status === "error") return { sent: false, reason: "post_refused_" + r.status };
  // A contact the caller already holds is not looked up again. One UChat has
  // just made, for a tenant who never wrote, is.
  const c = known ?? await uchatContact(toE164);
  if (!c) return { sent: false, reason: "no_contact" };
  if (!(await uchatDelivered(c.ns, t0))) return { sent: false, reason: "no_whatsapp_id", contactId: c.id };
  return { sent: true, contactId: c.id };
}

// The work a tool hands on after its answer has gone (17 Nov: the payment link's
// send). Supabase's edge runtime keeps the worker alive for a promise passed to
// EdgeRuntime.waitUntil; where there is none (Node's tests) it simply runs.
// Never throws.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
function background(p: Promise<unknown>): void {
  try {
    if (typeof EdgeRuntime !== "undefined" && typeof EdgeRuntime?.waitUntil === "function") {
      EdgeRuntime.waitUntil(p);
      return;
    }
  } catch {
    // fall through: the promise runs on its own
  }
  p.catch(() => {});
}

/** Interaction ids whose payment link is being sent right now (claimOnce). */
const SENDING = new Set<string>();

/** Calls whose office email went to WhatsApp (send_email_address): once per call, on this worker. */
const EMAIL_SENT = new Set<string>();

// ---------------------------------------------------------------------------
// The tools
// ---------------------------------------------------------------------------
// Each returns a short object the agent can read back. Keep the strings plain:
// they land in the model's context and anything florid there gets spoken.

const tools: Record<string, (args: any, ctx: CallContext) => Promise<unknown>> = {
  /**
   * They agreed to settle, so the link goes to their WhatsApp, now, while the
   * call is still on (20 Sep, owner decision -- until then this wrote a row and
   * nothing delivered it, and the agent had nowhere to put a URL).
   *
   * Identity is the call's own list: the charges the runner attached, and the
   * resident they belong to (the runner sends resident_id since 20 Sep; older
   * envelopes are resolved from the first charge). The link is oxsLinkFor()'s,
   * shared with the chat tool; the words above it are the chat model's; the
   * message goes through Chatwoot as the bot. One row per call -- the unique
   * index on (interaction_id) for voice rows has said so since 034, and the old
   * row-per-charge insert broke on any two-flat call -- carrying the targets'
   * total, the earliest month, and the link. `sent` on the row means delivered;
   * `requested` means minted or attempted and not delivered.
   *
   * The result is facts and never the link: a voice model reads out what it is
   * handed. Once per call: a second call finds the row and says so.
   *
   * Deliberately does NOT touch charges.status. A link that has been sent is
   * not a payment, and marking it as one would take the resident out of the
   * call queue for something they have not done yet.
   */
  async send_payment_link(args, ctx) {
    const t = targets(ctx, args);
    if (!t.ok) return { ok: false, error: t.error };
    const OFFICE = "The link was not sent. Say the office will send it, give the office number and, when the "
      + "result carries one, the request number (reference); do not say why it was not sent.";
    const miss = (reason: string, extra: Record<string, unknown> = {}) =>
      ({ ok: true, sent: false, reason, note: OFFICE, ...extra });

    const units = [...new Set(t.charges.map((c) => String(c.unit ?? "").trim()).filter(Boolean))];
    if (units.length > 1) {
      return { ok: true, sent: false, reason: "several_apartments",
        note: "Ask which apartment they mean, then call this again with that unit." };
    }

    let residentId = String(ctx.residentId ?? "").trim() || null;
    if (!residentId) {
      const { data: c } = await db.from("charges").select("resident_id").eq("id", t.charges[0].charge_id).maybeSingle();
      residentId = c?.resident_id ?? null;
    }
    if (!residentId) return miss("no_resident");
    const { data: r } = await db.from("residents")
      .select("id,phone,full_name,building,unit,oxs_ref").eq("id", residentId).maybeSingle();
    if (!r?.phone) return miss("no_resident");
    const last4 = String(r.phone).replace(/\D+/g, "").slice(-4);

    const iid = await interactionId(ctx);
    if (iid) {
      const { data: done } = await db.from("payment_links").select("status")
        .eq("interaction_id", iid).eq("channel", "voice").maybeSingle();
      if (done?.status === "sent") return { ok: true, sent: true, again: true, to_last4: last4 };
    }

    const unit = units[0] ?? String(r.unit ?? "").trim();
    const amount = t.charges.reduce((s, c) => s + (c.amount ?? 0), 0);
    const periods = t.charges.map((c) => c.period).filter((p): p is string => !!p).sort();
    const row: Record<string, unknown> = {
      charge_id: t.charges[0].charge_id,
      resident_id: r.id,
      interaction_id: iid,
      channel: "voice",
      amount,
      period: periods[0] ?? null,
      status: "requested",
      note: null,
    };
    const record = async () => {
      const { error } = await db.from("payment_links").insert(row);
      if (error) console.error("payment link row failed", error.message);
    };

    // 22 Sep, owner: "we need to open a ticket as well but if it sent to the
    // whatsapp make the ticket status resolved". The resident said yes to a
    // link, so the office gets a request either way: RESOLVED when the link
    // reached WhatsApp -- the record of what was sent -- and OPEN when it did
    // not, with the reason in Hebrew: the job of sending it by hand. Until
    // this existed, "the office will send it" was a sentence nobody heard;
    // the only trace was a payment_links row marked outside_window (his own
    // call, 22 Sep 14:27). Voice-opened, so migration 036's done-template
    // trigger never fires on it. A failed insert is logged, not thrown: by
    // then the link itself has already gone or not, and the resident is on
    // the line. Not filed for test numbers or when the agent has to ask
    // again (several apartments, no resident) -- nothing was agreed yet.
    const fileTicket = async (sent: boolean, why: string | null): Promise<{ reference?: string }> => {
      const what = `${monthsHe(periods).join(", ") || "ועד הבית"}, ${amount} ₪, דירה ${unit || "?"}`;
      const description = sent
        ? `קישור לתשלום ועד הבית נשלח לדייר בוואטסאפ במהלך השיחה (${what}).`
        : `הדייר הסכים בשיחה לקבל קישור לתשלום ועד הבית (${what}) והקישור לא נשלח: ` +
          `${LINK_MISS_HE[why ?? ""] ?? (why || "סיבה לא ידועה")}. יש לשלוח לו את הקישור.`;
      const { data: t, error } = await db.from("requests").insert({
        resident_id: r.id,
        interaction_id: iid,
        type: "payment",
        description,
        building: r.building ?? null,
        unit: unit || null,
        reported_unit: unit || null,
        reported_by_phone: String(r.phone),
        urgency: "normal",
        opened_via: channel(ctx),
        status: sent ? "resolved" : "open",
      }).select("id,reference").single();
      if (error || !t?.reference) {
        console.error("payment link ticket failed", error?.message ?? "no reference", last4);
        return {};
      }
      console.log("payment link ticket", sent ? "resolved" : "open", t.reference, last4);

      // A link that did not go is a job for a person, and since 23 Dec that is Collections in the tenant's own
      // chat (tellCollections), where they can send it, and not a call in OXS: from 27 Sep it went there, and from
      // 3 Dec (chat #142) with its type and the tenant's name, until Homies asked for every money matter in the
      // chat. A link that did go leaves nothing to do, so nobody is paged. Never for a probe or a test number.
      if (!sent) background(tellCollections(ctx, {
        reference: String(t.reference), description, building: String(r.building ?? ""), unit: unit || null,
        name: String(r.full_name ?? "").trim() || null, phone: String(r.phone), owed: 0, reason: "payment",
      }));
      return { reference: String(t.reference) };
    };

    // 10 Nov: the tenant is on the line while this runs, and on 26 Oct it ran
    // past Vapi's tool timeout (about 12 s against 10), so the model was told
    // the tool had failed and improvised. What does not depend on each other
    // runs together: the tenant's UChat contact (which says whether their 24
    // hours are open) and UChat's template list. A test number is never looked
    // up on UChat: it gets no message.
    //
    // 17 Nov (the owner, after a test call that waited about 8 s here: "the
    // delay is super trash ... make it fast"): only the link is waited for while
    // the tenant is on the line. The UChat lookups, the send, WhatsApp's id and
    // the office's rows run after the answer (background()), and the agent is
    // told the link is on its way (ON_ITS_WAY), never that it arrived. A send
    // that fails there files the OPEN ticket exactly as before, so the office
    // sends the link by hand.
    const sw = stopwatch();
    const isTest = TEST_PREFIXES.some((p) => String(r.phone).startsWith(p));
    const uchat = viaUchat();
    const uchatOn = uchat && !isTest && !!Deno.env.get("UCHAT_API_KEY");
    // A probe may ask for the template although the window is open, so the path
    // a debt call takes can be proven on a phone that wrote to us today.
    const forceTemplate = isProbeCall(ctx.callId) && args?.force_template === true;
    const got = await oxsLinkFor(r, unit, t.charges.map((c) => String(c.charge_id)));
    sw.lap("link");
    if (!got.ok) {
      row.note = got.reason;
      await record();
      return withSpoken(miss(got.reason, await fileTicket(false, got.reason)));
    }
    row.apartment_id = got.apartmentId;
    row.payer_id = got.payerId;
    row.link = got.link;
    if (isTest) {
      row.note = "test_number";
      await record();
      return miss("test_number");
    }
    const key = iid ? String(iid) : null;
    if (!claimOnce(SENDING, key)) return { ok: true, sent: true, again: true, to_last4: last4, note: ON_ITS_WAY };

    let answered = 0;
    const deliver = async () => {
      const [contact, synced] = await Promise.all([
        uchatOn ? uchatContact(String(r.phone)).catch(() => null) : Promise.resolve(null),
        uchatOn
          ? uchatTemplates().catch(() => ({} as Record<string, UchatTemplate>))
          : Promise.resolve({} as Record<string, UchatTemplate>),
      ]);
      sw.lap("lookups");

      const withLine = async () => {
        const line = await whatsappLine({
          first_name: String(r.full_name ?? "").trim().split(/\s+/)[0] ?? "",
          building: r.building ?? "", unit, months: monthsHe(periods), amount,
        });
        sw.lap("line");
        return (line ? line + "\n" : "") + got.link;
      };
      let d: Delivery;
      if (!uchat) {
        // The line is written only if the window is open (whatsappDeliver asks Chatwoot first).
        d = await whatsappDeliver(String(r.phone), String(r.full_name ?? ""), withLine);
        sw.lap("text");
      } else if (!uchatOn) {
        console.warn("whatsapp delivery OFF: UCHAT_API_KEY unset");
        d = { sent: false, reason: "unavailable" };
      } else if (!forceTemplate && windowOpen(contact?.lastIn ?? 0, Date.now())) {
        // Their 24 hours are open, so free text can go, and only now is the
        // model's line worth its seconds. On a shut window the template is the
        // message, and until 10 Nov the line was written first and thrown away.
        d = await uchatDeliver(String(r.phone), await withLine(), contact);
        sw.lap("text");
      } else {
        d = { sent: false, reason: "outside_window", conversationId: contact?.id ?? 0 };
      }

      // 23 Sep: a debt call is OUTBOUND -- we ring someone who has not written to
      // us -- so Meta's 24-hour window is shut by default and the free-text link
      // above is refused (`outside_window`). That was the normal case for this
      // agent, not an edge case: the owner's own 22 Sep call ended with "the
      // office will send it". A Meta template is allowed to cross that window, so
      // the link goes again as `payment_link_he` into the same conversation, and
      // from here on the call behaves exactly as if the first message had landed.
      // Only for outside_window: `no_contact` and `no_conversation` mean there is
      // nowhere to send anything, and a template does not create a conversation.
      let viaTemplate = false;
      const linkParams = {
        "1": monthsHe(periods).join(", ") || "ועד הבית",
        "2": String(amount),
        "3": got.link,
      };
      // Through UChat a template needs no conversation first: UChat makes the
      // contact, so a resident who never wrote to the number can still get it.
      if (uchat && !d.sent && d.reason === "outside_window") {
        const ut = synced[PAYMENT_TEMPLATE];
        if (!ut) {
          console.warn("payment link template not synced (uchat)", PAYMENT_TEMPLATE, last4);
        } else {
          const sent = await uchatTemplate(String(r.phone), PAYMENT_TEMPLATE, ut, linkParams, contact);
          sw.lap("template");
          if (sent.sent) {
            viaTemplate = true;
            d = { sent: true, conversationId: sent.contactId };
            console.log("payment link sent as template (uchat)", sent.contactId, last4);
          } else {
            console.error("payment link template refused (uchat)", last4, sent.reason.slice(0, 80));
          }
        }
      }
      const shut = !uchat && !d.sent && d.reason === "outside_window" ? d.conversationId ?? 0 : 0;
      if (shut) {
        const admin = Deno.env.get("CHATWOOT_API_TOKEN") ?? "";
        const bot = Deno.env.get("CHATWOOT_BOT_TOKEN") ?? "";
        const t = admin && bot ? (await syncedTemplates(admin))[PAYMENT_TEMPLATE] : undefined;
        if (!t) {
          console.warn("payment link template not synced", PAYMENT_TEMPLATE, last4);
        } else {
          const sent = await sendTemplate(admin, bot, shut, PAYMENT_TEMPLATE, t, linkParams);
          if (sent.sent) {
            viaTemplate = true;
            d = { sent: true, conversationId: shut };
            console.log("payment link sent as template", shut, last4);
          } else {
            console.error("payment link template refused", shut, last4, sent.reason.slice(0, 80));
          }
        }
      }
      row.status = d.sent ? "sent" : "requested";
      row.note = d.sent ? (viaTemplate ? "whatsapp_template" : "whatsapp") : d.reason;
      // The row and the office's ticket do not depend on each other. A send that
      // failed files the OPEN ticket: the office sends the link by hand.
      await Promise.all([record(), fileTicket(d.sent, d.sent ? null : d.reason)]);
      sw.lap("rows");
      // Never the link or the text: the last digits, how it went, when the agent
      // was answered, and each step's time.
      console.log("payment link timing ms", last4,
        d.sent ? (viaTemplate ? "template" : "text") : d.reason, `answered ${answered},`, sw.text());
    };
    answered = sw.total();
    background(
      deliver()
        .catch((e) => console.error("payment link delivery threw", last4, String(e).slice(0, 120)))
        .finally(() => { if (key) SENDING.delete(key); }),
    );
    return { ok: true, sent: true, to_last4: last4, note: ON_ITS_WAY };
  },

  /**
   * 26 Nov (the owner, after the call to Ido: "say it in one go and if asked say it again spell it
   * slowly and if you want i can send it via whatsapp"): the office email for a receipt, written
   * out on WhatsApp. On that call the tenant could not catch the address, asked for it on WhatsApp,
   * and heard that it could not be sent. It goes to the number Homies has on file, the payment
   * link's way: free text while the tenant's 24 hours are open, else the `receipt_email_he` template
   * into the same conversation.
   *
   * The tenant hears "on its way" only when it can go. No number, a test number, or a shut window
   * while the template is not approved and synced yet answer `sent: false` at once, and the agent
   * says the address again slowly. The send itself runs after the answer, so the line never waits
   * on Chatwoot. Logs ids and last digits, never the text.
   */
  async send_email_address(_args, ctx) {
    const miss = (reason: string) => ({ ok: true, sent: false, reason,
      note: "It was not sent. Say the email once more, slowly and spelled, and do not offer WhatsApp again; "
        + "do not say why." });
    const admin = Deno.env.get("CHATWOOT_API_TOKEN") ?? "";
    const bot = Deno.env.get("CHATWOOT_BOT_TOKEN") ?? "";
    if (viaUchat() || !admin || !bot) return miss("unavailable");

    let residentId = String(ctx.residentId ?? "").trim() || null;
    if (!residentId && ctx.charges.length) {
      const { data: c } = await db.from("charges").select("resident_id")
        .eq("id", ctx.charges[0].charge_id).maybeSingle();
      residentId = c?.resident_id ?? null;
    }
    if (!residentId) return miss("no_resident");
    const { data: r } = await db.from("residents").select("phone,full_name").eq("id", residentId).maybeSingle();
    if (!r?.phone) return miss("no_resident");
    const phone = String(r.phone);
    const name = String(r.full_name ?? "");
    const last4 = phone.replace(/\D+/g, "").slice(-4);
    if (TEST_PREFIXES.some((p) => phone.startsWith(p))) return miss("test_number");

    const key = "email:" + String(ctx.callId ?? "");
    if (EMAIL_SENT.has(key)) return { ok: true, sent: true, again: true, to_last4: last4, note: EMAIL_ON_ITS_WAY };

    // Without the template the address can only go inside the window, and only Chatwoot knows that.
    const t = (await syncedTemplates(admin))[EMAIL_TEMPLATE];
    if (!t) {
      const conv = await chatwootConversationFor(admin, phone, name);
      if (!conv.ok) return miss(conv.reason);
      const meta = await cw(admin, "GET", `/conversations/${conv.convId}`).catch(() => null);
      if (!meta || meta.status >= 300 || !freeTextAllowed(meta.j)) return miss("no_template");
    }
    EMAIL_SENT.add(key);

    background((async () => {
      let d = await whatsappDeliver(phone, name, emailMessage(OFFICE_EMAIL));
      let how = "text";
      if (!d.sent && d.reason === "outside_window" && d.conversationId && t) {
        how = "template";
        const s = await sendTemplate(admin, bot, d.conversationId, EMAIL_TEMPLATE, t, { "1": OFFICE_EMAIL });
        if (s.sent) d = { sent: true, conversationId: d.conversationId };
        else console.error("email address template refused", d.conversationId, last4, s.reason.slice(0, 80));
      }
      console.log("email address", last4, d.sent ? how : d.reason);
    })().catch((e) => console.error("email address delivery threw", last4, String(e).slice(0, 120))));
    return { ok: true, sent: true, to_last4: last4, note: EMAIL_ON_ITS_WAY };
  },

  /**
   * The "done" message (22 Sep): drains the `ticket_notices` outbox that the
   * trigger in migration 036 fills when a WhatsApp ticket turns resolved, and
   * sends each as the Meta template named on the row -- a template, because
   * the resident has usually not written to us in 24 hours and Meta refuses
   * free text outside that window. Called by the n8n cron "Homies — ticket
   * notices" every two minutes, never by a model; the envelope is the same.
   *
   * Chatwoot sends a template when a message carries `template_params`
   * (name, category, language, namespace, processed_params); `content` is
   * the filled-in text for the inbox's own record. The BOT token posts, so
   * the chat workflow sees `agent_bot` and neither answers it nor reads it
   * as a takeover. A template Chatwoot has not synced yet leaves the row
   * pending (a wait, not a failure); Meta's refusal marks it failed with
   * Meta's reason; five failures and the row is left alone. Never logs the
   * text: counts and last digits.
   */
  async send_ticket_notices(args, _ctx) {
    if (viaUchat()) return await ticketNoticesViaUchat(args);
    const admin = Deno.env.get("CHATWOOT_API_TOKEN") ?? "";
    const bot = Deno.env.get("CHATWOOT_BOT_TOKEN") ?? "";
    if (!admin || !bot) return { ok: false, error: "chatwoot tokens unset" };
    const limit = Math.min(Math.max(Number(args?.limit) || 20, 1), 100);
    const { data: rows, error } = await db.from("ticket_notices")
      .select("id,phone,template,params,attempts")
      .eq("status", "pending").lt("attempts", 5)
      .order("created_at", { ascending: true }).limit(limit);
    if (error) return { ok: false, error: error.message };
    const out = { ok: true, sent: 0, failed: 0, skipped: 0, waiting: 0 };
    if (!rows?.length) return out;

    // The inbox's synced templates, once per drain rather than once per row.
    const synced = await syncedTemplates(admin);

    for (const n of rows) {
      const last4 = String(n.phone).replace(/\D+/g, "").slice(-4);
      const mark = (patch: Record<string, unknown>) => db.from("ticket_notices").update(patch).eq("id", n.id);
      if (TEST_PREFIXES.some((p) => String(n.phone).startsWith(p))) {
        await mark({ status: "skipped", error: "test_number" });
        out.skipped++;
        continue;
      }
      const t = synced[String(n.template)];
      if (!t) {
        await mark({ error: "template_not_synced" });
        out.waiting++;
        continue;
      }
      const params: Record<string, string> = n.params ?? {};
      try {
        const conv = await chatwootConversationFor(admin, String(n.phone), "");
        if (!conv.ok) {
          await mark({ status: "failed", error: conv.reason, attempts: n.attempts + 1 });
          out.failed++;
          continue;
        }
        const r = await sendTemplate(admin, bot, conv.convId, String(n.template), t, params);
        if (!r.sent) {
          await mark({ status: "failed", error: r.reason, attempts: n.attempts + 1, conversation_id: conv.convId });
          console.error("ticket notice failed", conv.convId, last4, r.reason.slice(0, 80));
          out.failed++;
          continue;
        }
        await mark({ status: "sent", error: null, attempts: n.attempts + 1, conversation_id: conv.convId, sent_at: new Date().toISOString() });
        console.log("ticket notice sent", conv.convId, last4);
        out.sent++;
      } catch (e) {
        await mark({ status: "failed", error: String(e).slice(0, 200), attempts: n.attempts + 1 });
        out.failed++;
      }
    }
    return out;
  },

  /**
   * Retired 4 Aug — no longer offered to the agent, kept so a stale assistant
   * still gets an answer. authorization_captured was the difference between
   * "a person may charge the card on file" and "the office has to call them".
   */
  async open_payment_ticket(args, ctx) {
    if (!ctx.chargeId) return { ok: false, error: "no charge on this call" };
    const captured = args?.authorization_captured === true;
    const iid = await interactionId(ctx);

    // The constraint would reject this anyway; failing here says why.
    if (captured && !iid) {
      return { ok: false, error: "cannot capture authorisation without a call record" };
    }

    // No card, no authorisation — the claim cannot be true whatever the agent
    // believed. It believed it on 4 Aug: a resident with no card on file was
    // told there was one and a ticket was written claiming they had approved a
    // charge to it. The prompt is asked not to do this; here it cannot.
    if (captured && !ctx.cardLast4) {
      return {
        ok: false,
        error: "no card on file for this resident — authorisation cannot be captured",
      };
    }

    const { data, error } = await db
      .from("payment_tickets")
      .insert({
        charge_id: ctx.chargeId,
        resident_id: ctx.residentId,
        interaction_id: iid,
        authorization_captured: captured,
        amount: ctx.amount,
        period: ctx.period,
        card_last4: ctx.cardLast4,
        note: args?.note ?? null,
      })
      .select("id")
      .single();

    if (error) return { ok: false, error: error.message };

    // Stop the same debt being called about again while a person reviews it.
    await db.from("charges").update({ status: "pending_charge" }).eq("id", ctx.chargeId);

    return { ok: true, ticket_id: data.id, authorization_captured: captured };
  },

  /**
   * `said` is their own words and is required. Our parse of a spoken Hebrew date
   * is the thing most likely to be wrong later, so what they actually said is
   * kept beside it and outranks it when a promise is disputed.
   */
  async log_promise_to_pay(args, ctx) {
    if (!args?.said) return { ok: false, error: "said is required" };
    const t = targets(ctx, args);
    if (!t.ok) return { ok: false, error: t.error };

    const iid = await interactionId(ctx);
    const { error } = await db.from("promises_to_pay").insert(
      t.charges.map((c) => ({
        charge_id: c.charge_id,
        interaction_id: iid,
        promised_date: args?.promised_date ?? null,
        said: String(args.said),
      })),
    );

    return error
      ? { ok: false, error: error.message }
      : { ok: true, charges_written: t.charges.length };
  },

  /**
   * There is no standing_orders table and there should not be one — the agent
   * cannot set a standing order up, only record that they asked for one.
   *
   * IT WRITES TWO ROWS, AND THE SECOND ONE IS WHY THIS WORKS AT ALL.
   * Until 18 Aug it wrote only the `call_outcomes` flag, with a comment saying
   * that was "where a person will look for it". Nobody looks there: the Calls
   * page has five tabs and none of them filters on `standing_order_requested`
   * or `office_to_contact`. Two residents had agreed to set one up and were
   * waiting on an office that had never been told. So it now also opens a
   * request — the queue staff actually work from, with a reference the resident
   * can quote — and the flag stays, because the flag is what the collections
   * side reads off the call.
   *
   * The same silence applied to `transfer_to_human`, which writes the same
   * table and is read by nobody. Since 14 Dec its every hand-over on a debt
   * call also pages Collections (teamnote.ts).
   */
  async request_standing_order(args, ctx) {
    // WhatsApp (5 Nov, Yariv's change 3): no call and no charges, so who is
    // asking is the number they write from. Its own path: standingOrderByChat.
    if (channel(ctx) === "whatsapp") return await standingOrderByChat(args, ctx);
    // An incoming call (8 Nov, the same change on the phone): nobody was rung
    // and nothing owed is on the call, so who is asking is told on the call.
    if (!dialled(ctx)) return await standingOrderByCall(args, ctx);
    if (!ctx.charges.length) return { ok: false, error: "no charge on this call" };
    const iid = await interactionId(ctx);

    // Call-level, and takes no apartment. A standing order is an arrangement
    // with a person about their monthly payment; "a standing order for flat 4
    // only" is not a thing the office sets up, so offering the split here would
    // let the agent record a request nobody can act on.
    await db.from("call_outcomes").insert({
      charge_id: ctx.charges.length === 1 ? ctx.charges[0].charge_id : null,
      resident_id: ctx.residentId,
      interaction_id: iid,
      outcome: "office_to_contact",
      standing_order_requested: true,
    });

    // `requests.building` is NOT NULL, and an outbound call carries the building
    // in its variables — but a call started without them would otherwise fail
    // the insert and turn a resident who said yes into an error. Fall back to
    // what we hold on the resident, and if there is still nothing, keep the flag
    // and skip the ticket rather than failing the tool. A recorded yes with no
    // ticket is bad; a yes that errors out mid-call is worse.
    let building = ctx.building;
    if (!building && ctx.residentId) {
      const { data: r } = await db.from("residents").select("building")
        .eq("id", ctx.residentId).limit(1);
      building = r?.[0]?.building ?? null;
    }
    if (!building) return { ok: true, request_opened: false };

    // One open ticket per resident, with NO time window — unlike open_request's
    // 30-minute guard. A leak reported again next morning is a new fact; a
    // standing order asked for again next month is the same unmet request, and
    // stacking a second ticket on it tells the office there are two arrangements
    // to set up when there is one.
    const { data: already } = await db
      .from("requests")
      .select("reference")
      .eq("oxs_ref", STANDING_ORDER_REF)
      .eq("resident_id", ctx.residentId)
      .in("status", ["open", "in_progress", "needs_review"])
      .limit(1);
    if (already && already.length) {
      return withSpoken({ ok: true, reference: already[0].reference, duplicate: true });
    }

    const { data, error } = await db
      .from("requests")
      .insert({
        resident_id: ctx.residentId,
        interaction_id: iid,
        type: "other",
        description:
          "בקשה להוראת קבע. הדייר ביקש בשיחה להסדיר את התשלום החודשי " +
          "בהוראת קבע — יש ליצור איתו קשר להסדרה.",
        building,
        unit: ctx.unit,
        urgency: "normal",
        opened_via: channel(ctx),
        // Not an OXS id. Same use as save_partial_request's `partial:` sentinel:
        // a marker this handler can find its own rows by. The unique index on
        // this column is scoped to `opened_via = 'oxs'`, so repeating it here is
        // legal and deliberate.
        oxs_ref: STANDING_ORDER_REF,
      })
      .select("reference")
      .single();

    // The flag is already written and the resident already said yes. A failed
    // insert loses the ticket, not the outcome, so it is reported and not thrown.
    if (error) return { ok: true, request_opened: false, error: error.message };

    // 8 Nov: collections hears of it by email, as on WhatsApp (Yariv's change 3).
    // The number is the one this call rang. Never for check_tools.py's probes.
    if (!isProbeCall(ctx.callId)) {
      const emailed = await standingOrderMail({
        reference: data.reference, name: (await residentName(ctx.residentId)) ?? "",
        phone: ctx.callerPhone ?? "", building, unit: ctx.unit ?? "", said: "", channel: "voice",
      });
      console.log("standing order", data.reference, emailed ? "handed to the email" : "NOT emailed");
    }
    return withSpoken({ ok: true, reference: data.reference });
  },

  /**
   * They say they already paid. The agent never asks when or how.
   *
   * Takes an apartment, and this is the tool the whole feature turns on. A
   * resident with two flats who says "I paid for four" has disputed four. Before
   * this, the only shape available was disputing the call — so the office
   * received a claim against both flats, one of which the resident never made,
   * and the honest one got buried in it.
   */
  async log_disputed_payment(args, ctx) {
    const t = targets(ctx, args);
    if (!t.ok) return { ok: false, error: t.error };

    const iid = await interactionId(ctx);
    const { error } = await db.from("payment_disputes").insert(
      t.charges.map((c) => ({
        charge_id: c.charge_id,
        interaction_id: iid,
        receipt_requested: true,
      })),
    );
    if (error) return { ok: false, error: error.message };

    await setStatus(t.charges, "disputed");
    return { ok: true, charges_written: t.charges.length };
  },

  /**
   * A resident asks what happened to a ticket. Read-only, and the answer is
   * live: these rows are the system of record for tickets opened here, so no
   * freshness caveat is owed — PRD §2.2's caveat is about OXS-side status,
   * which this deliberately does not touch.
   *
   * Lookup order mirrors open_request's asymmetry: an explicit reference wins,
   * then the resident on the call, then building+unit — context first,
   * arguments second. The reference matches on its serial alone - see
   * `serialOf` - because a caller says "אלף שלוש עשרה", not "255-1013-26", and
   * because tickets opened before 18 Aug still carry the old HM- shape.
   */
  /**
   * Is this a building we manage, and does that apartment exist in it.
   *
   * Asked for 13 Aug. The bot asks a resident which building and which
   * apartment they are reporting from, and until now there was nothing to
   * check the answer against: `residents.building` is a string composed at
   * import time and stored, which is enough to file a ticket and useless for
   * verifying one. A caller who named a street we do not manage, or apartment
   * 40 in a building with 25 flats, was recorded verbatim and the ticket went
   * to a person to puzzle out.
   *
   * The matching itself is `matchBuilding()` above, shared with
   * `open_request` so a ticket is filed against the same building that was
   * verified. This handler is the part that turns an outcome into something a
   * bot can say.
   *
   * THE THREE ANSWERS
   * Found, not found, and *found the street but not that number*. Until 20 Dec
   * the third came back with the numbers we manage on that street, so the bot
   * could say "we manage הרצל 12 and הרצל 16, not 14". Homies asked for the
   * opposite (chat #255): the bot never tells anyone which buildings we manage.
   * Both misses now carry OTHER_ADDRESS, which has the agent say the address is
   * not familiar and ask whether the building has another one; `reason` still
   * tells them apart, for the logs. Apartments are unchanged: the flat range
   * comes back with the refusal, so the reply can be "that building has flats
   * 1 to 25".
   *
   * AMBIGUITY IS RETURNED, NEVER RESOLVED
   * Two candidates come back as two candidates for the bot to ask about. This
   * is feature 01's confidence floor: below it, unmatched beats guessed. A
   * ticket filed against a confidently wrong building reads correct to
   * everyone who sees it and sends a van to the wrong street.
   */
  async verify_address(args, ctx) {
    const unit = unitOf(args?.unit);
    const m = await matchBuilding(args?.building);

    if (m.status === "empty") {
      return { ok: true, building_found: false, reason: "need_building" };
    }
    if (m.status === "street_unknown") {
      return { ok: true, building_found: false, reason: "street_unknown",
        ...(latinStreet(args?.building) ? { hint: LATIN_HINT } : { note: OTHER_ADDRESS }) };
    }
    if (m.status === "need_number" || m.status === "number_off_street") {
      return {
        ok: true,
        building_found: false,
        // The bot says a different sentence for each, which is the whole point
        // of keeping them apart: nothing was said is not the wrong thing said.
        // 20 Dec: neither carries the numbers we manage (OTHER_ADDRESS).
        reason: m.status === "need_number" ? "need_number" : "number_not_on_street",
        ...(m.status === "need_number" ? { street: m.street.street } : { note: OTHER_ADDRESS }),
      };
    }
    if (m.status === "ambiguous") {
      return {
        ok: true,
        building_found: false,
        reason: "ambiguous",
        candidates: m.candidates.map((b: any) => b.address).slice(0, 5),
      };
    }

    const b: any = m.building;
    const out: Record<string, unknown> = {
      ok: true,
      building_found: true,
      // The string the ticket should carry: the address as we write it, not as
      // the resident phrased it. `open_request` re-derives the same value
      // server-side, so a bot that ignores this cannot file a differently
      // spelled duplicate — but it is returned so the bot can read it back for
      // confirmation, which is the one place a wrong match gets caught.
      building: b.address,
      city: b.city,
      // 10 Dec: the address they gave is this building's second address (addresses.ts).
      ...(m.second ? { address_given: secondAddressText(m.second),
                       note: secondAddressNote(m.second, String(b.address), false) } : {}),
    };

    const { data: flats } = await db.from("apartments")
      .select("number,order_index").eq("building_id", b.id)
      .order("order_index", { ascending: true });
    const numbers = (flats ?? []).map((f: any) => String(f.number).trim());
    // A building with no apartments imported is a gap in the sync, not a
    // building with no flats. Saying "that flat does not exist" off missing
    // data would be a confident lie, so the unit is left unchecked instead.
    const known = numbers.length > 0;
    if (known) {
      out.apartment_count = numbers.length;
      // The spoken range comes from the NUMERIC flats only. 138 of the 4,092
      // are labels rather than numbers — חנות, מסחר 2, מחסן, חניה 43,
      // דירת ועד — and they sort by `order_index` like anything else, so the
      // last row of a building is quite often a shop. Read straight off the
      // ends of the list, the helpful sentence becomes "this building has
      // apartments 1 to חנות".
      const digits = numbers.filter((n) => /^\d+$/.test(n)).map(Number);
      if (digits.length) {
        out.first_unit = String(Math.min(...digits));
        out.last_unit = String(Math.max(...digits));
      }
    }

    if (!unit) {
      // Not an error. A lift, a lobby or a stairwell has no apartment, and the
      // prompt has said so since 8 Aug — the tool must not push back on the one
      // case the prompt spent a section getting right.
      out.unit_checked = false;
      return out;
    }

    out.unit_checked = known;
    if (known) {
      // Compared through norm() on BOTH sides, for the same reason street names
      // are. `לואי מרשל 41` numbers its flats `1א'`, `1ב'`, `2א'` — number plus
      // a Hebrew letter plus a geresh — and nobody types the geresh. A raw
      // string compare tells a resident of 3א that their own flat does not
      // exist, which is the most insulting possible way for this feature to be
      // wrong.
      const want = norm(unit);
      out.unit_found = numbers.some((n) => norm(n) === want);
      out.unit = unit;
    }
    return out;
  },

  async get_request_status(args, ctx) {
    const fields =
      "reference,type,description,status,urgency,building,unit,created_at,updated_at";
    let rows: any[] | null = null;
    // How many recent requests in this building are NOT the one the caller
    // asked about. A count and nothing else — it is the most the agent is
    // allowed to say about somebody else's fault.
    let othersInBuilding = 0;
    // True when the caller named a building and nothing else, so their own
    // request cannot be told from a neighbour's.
    let namedNothing = false;
    // 5 Oct: the category named matched nothing in the caller's own flat, so
    // the flat's requests come back whole (see below).
    let typeUnmatched = false;
    // 8 Nov: how many of their tickets are open in all, set only when that is
    // more than the open ones listed (the WhatsApp lookup by number, below).
    let openTotal: number | undefined;
    // 8 Nov, later: true when that count is of the kind asked about, not of them all.
    let openOfKind = false;

    const serial = serialOf(args?.reference);
    if (serial) {
      const { data, error } = await db
        .from("requests")
        .select(fields)
        .or(`reference.like.%-${serial}-%,reference.like.%-${serial}`)
        .order("created_at", { ascending: false })
        .limit(3);
      if (error) return { ok: false, error: error.message };
      rows = data;
    }

    // A REFERENCE ONE DIGIT SHORT IS A NEAR MISS, NOT A DEAD END.
    // On 19 Aug a caller said "one zero six three" and the agent passed "106" —
    // it dropped a digit somewhere between the transcriber and the tool call.
    // Three digits is below a serial's length, so this returned nothing and the
    // caller was told their reference does not exist. It did: 255-1063-26.
    //
    // Rather than fail, fill the missing digit with a wildcard and hand back the
    // handful that match. `partial_reference` is the agent's cue to read them
    // back and ask which — never to pick one, because picking is how somebody is
    // told about a stranger's fault.
    if (!rows?.length) {
      const short = String(args?.reference ?? "").replace(/\D/g, "");
      if (short.length === 3) {
        // Ten, because the missing digit has ten possible values and a limit
        // below that silently drops candidates. Measured at four: "106" came
        // back as 1064-1067 and cut off 1063, which was the one the caller
        // actually wanted — a near-miss recovery that confidently offers the
        // wrong four is worse than the dead end it replaced.
        const { data } = await db
          .from("requests")
          .select(fields)
          .like("reference", `%-${short}_-%`)
          .order("created_at", { ascending: false })
          .limit(10);

        // More than three is not a question anybody can answer out loud. Say
        // there are several and ask for the number again, rather than reading a
        // list of near-identical references down a phone.
        if (data && data.length > 3) {
          return { ok: true, found: 0, partial_reference: true,
                   too_many: data.length, requests: [] };
        }

        if (data?.length) {
          return {
            ok: true,
            found: data.length,
            partial_reference: true,
            as_of: "live",
            requests: data.map((r: any) => ({
              reference: r.reference,
              status: r.status,
              type: r.type,
              urgency: r.urgency,
              opened: String(r.created_at).slice(0, 10),
              last_update: String(r.updated_at).slice(0, 10),
              description: r.description ? String(r.description).slice(0, 200) : null,
            })),
          };
        }
      }
    }

    if (!rows?.length && ctx.residentId) {
      const { data, error } = await db
        .from("requests")
        .select(fields)
        .eq("resident_id", ctx.residentId)
        .order("created_at", { ascending: false })
        .limit(3);
      if (error) return { ok: false, error: error.message };
      rows = data;
    }

    // ON WHATSAPP THE SENDER'S NUMBER FINDS THEIR TICKETS (19 Oct).
    // "מה קורה עם הקריאה שפתחתי?" twice got "send me the ticket number or the
    // address" twice (executions 114528, 114536). Nothing here read the number
    // the chat always carries, while get_payment_link finds the flat by it.
    // Two ways to theirs, both tried: the number on the ticket, which every
    // ticket this channel opens stores (reported_by_phone, 13 of 14), and the
    // resident rows that carry the number, which is how the OXS import links a
    // ticket (914 of the newest 1,000 tickets: a resident_id and no phone) --
    // and an owner of several flats has several resident rows. Their own
    // tickets are theirs, so descriptions come back whole. A reference they
    // typed still wins above and is never second-guessed by this; a building
    // they named is used below only when the number found nothing, so a
    // neighbour's address never widens an answer.
    let byPhone = false;
    if (!rows?.length && !serial && channel(ctx) === "whatsapp") {
      const mine = reporterPhone(ctx);
      if (mine) {
        const type = String(args?.type ?? "").trim();
        // 8 Nov: 50 a side, not 5. Only three are listed, but the count of the
        // open ones below has to see them all.
        const own = (q: any) => {
          if (type !== "payment") q = q.or("type.is.null,type.neq.payment");
          return q.order("created_at", { ascending: false }).limit(50);
        };
        const { data: who } = await db.from("residents").select("id").eq("phone", mine);
        const ids = (who ?? []).map((r: any) => String(r.id));
        const [byTicket, byResident] = await Promise.all([
          own(db.from("requests").select(fields).eq("reported_by_phone", mine)),
          ids.length
            ? own(db.from("requests").select(fields).in("resident_id", ids))
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (byTicket.error) return { ok: false, error: byTicket.error.message };
        if (byResident.error) return { ok: false, error: byResident.error.message };
        const seen = new Set<string>();
        const theirs = [...(byTicket.data ?? []), ...(byResident.data ?? [])]
          .filter((r: any) => !seen.has(String(r.reference)) && seen.add(String(r.reference)))
          .sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)));
        if (theirs.length) {
          let picked = type ? theirs.filter((r) => matchesType(r, type)) : theirs;
          if (type && !picked.length) {
            picked = theirs;
            typeUnmatched = true;
          }
          rows = picked.slice(0, 3);
          byPhone = true;
          // THE THREE NEWEST ARE NOT ALL THERE IS (8 Nov, the Grok tester's
          // fourth run). "יש לך שלוש קריאות פתוחות", in C5 and again in C10,
          // while the number had 17 and then 20 open: three came back, every
          // one open, and nothing said there were more. The list stays three;
          // the count says how many are open.
          const isOpen = (r: any) =>
            ["open", "in_progress", "needs_review"].includes(String(r.status));
          const openAll = picked.filter(isOpen).length;
          if (openAll > rows.filter(isOpen).length) openTotal = openAll;
          // Asked about the lift, it is the lift's tickets that were counted:
          // "4 open in all" would have been said of 4 out of 20 (8 Nov, later).
          openOfKind = !!type && !typeUnmatched;
        }
      }
    }

    // The building, and the apartment only if there is one.
    //
    // BOTH HALVES OF THIS CHANGED ON 19 AUG, AND BOTH WERE WRONG THE SAME WAY:
    // they assumed the caller would hand over a database value.
    //
    // 1. The match was `.eq`, so it wanted the building's name character for
    //    character — "סוקולוב 86, תל אביב - יפו", punctuation and city included.
    //    A caller says "Sokolov", or "Herzl", or "building one". Measured: an
    //    exact name matched, and the same name in lower case, the same name
    //    without its number, and anything a person would actually say all
    //    returned nothing. `ilike %…%` is what a caller can reach.
    //
    // 2. The apartment was REQUIRED, and for a shared fault that is the wrong
    //    question. A lift, a lobby light, a gate, a bin store — none of them are
    //    in a flat, and asking somebody which apartment their elevator is in is
    //    a question with no answer. The building alone is now a complete query.
    if (!rows?.length) {
      const building = ctx.building || args?.building || "";
      let unit = unitOf(ctx.unit || args?.unit);

      // A LIFT IS NOT IN A FLAT, AND THIS IS WHERE THAT STOPS BEING ADVICE.
      // The prompt tells the agent not to ask for an apartment when the fault is
      // a shared one, and on 19 Aug it asked anyway — twice in one call — then
      // passed the answers through: `{type: elevator, unit: "300"}`, and again
      // with "107". Both filtered the building's requests down to a flat that
      // has nothing to do with the lift, and both returned nothing while the
      // ticket sat there.
      //
      // An instruction the model can ignore is not a constraint. These five
      // categories cannot be inside anybody's apartment, so the apartment is
      // dropped here regardless of what arrived with it.
      if (unit && ["elevator", "lighting", "cleaning", "gardening",
                   "fire_safety"].includes(String(args?.type ?? ""))) {
        unit = null;
      }

      if (building) {
        // Canonicalize the way open_request does before matching. The rows
        // carry OUR form of the address — "אבטליון 4, הרצליה", comma included
        // — and a caller types "אבטליון 4 הרצליה", which a contiguous ilike
        // does not find (missed live 27 Aug: the building's open elevator
        // ticket, invisible over one comma). matchBuilding parses street and
        // number; when it resolves, its canonical address IS the string on
        // the rows. When it does not (a Latin spelling, an unmanaged street),
        // the raw text keeps its ilike chance, and the answer carries
        // building_unrecognized so the agent can say "לא זיהיתי את הכתובת"
        // instead of the false "אין קריאות פתוחות".
        const mb = await matchBuilding(building);
        const needle = mb.status === "found" ? String(mb.building.address) : building;
        // var, deliberately: the final return sits outside this block and
        // needs to see it. False when the address resolved or was never given.
        var buildingUnrecognized = mb.status !== "found";
        let q = db.from("requests").select(fields).ilike("building", `%${needle}%`);
        if (unit) q = q.eq("unit", unit);
        // The caller almost always names the thing — "the elevator", "the
        // lighting". Without it, a building with no apartment given returns
        // every recent request in the building and the agent reads out
        // somebody else's leak.
        //
        // BUT IT NARROWS AN ANSWER; IT NEVER CAUSES THERE TO BE NONE.
        // Added as a hard `.eq` on 19 Aug and wrong within the hour. A caller
        // asked about the lift and heard "I could not find any recent request
        // about the elevator" while `255-1063-26` — description "elevator
        // issue" — sat in the table. The row's `type` is `other`, because the
        // agent that opened it inferred the category and got it wrong, and the
        // filter then trusted that mistake over the caller.
        //
        // The type is written by an inference and the question is asked by a
        // person; where they disagree, the person is the one who knows. So it
        // is a soft filter: narrow with it, and if that empties the answer,
        // ask again without it. The cost is one extra query on the runs that
        // would otherwise have returned nothing.
        // One query, unfiltered by category, and the sorting happens here.
        //
        // The category filter used to run in the database and fall back to the
        // whole building when it matched nothing — which is how a caller asking
        // about the lift was read another resident's stolen parcel. Now
        // everything in the building comes back and `matchesType` splits it:
        // what the caller named is answered in full, and the rest is a NUMBER.
        // Never a description, never a reference, never a category.
        const type = String(args?.type ?? "").trim();
        // 5 Oct: a payment record is not a fault. Flat 2 of בר כוכבא 23 had
        // seven, and on a lookup that read five rows they were most of them.
        if (type !== "payment") q = q.or("type.is.null,type.neq.payment");
        // 5 Oct: read wide, answer narrow. Five rows for a flat (twelve for a
        // building) were read BEFORE the category split, so a flat with a few
        // newer tickets hid the one asked about.
        const { data, error } = await q
          .order("created_at", { ascending: false })
          .limit(unit ? 20 : 30);
        if (error) return { ok: false, error: error.message };

        const all = data ?? [];
        let mine = type ? all.filter((r) => matchesType(r, type)) : all;
        // 5 Oct: IN HIS OWN FLAT, A CATEGORY THAT MATCHES NOTHING IS A GUESS,
        // NOT AN ANSWER. Assaf Clix asked about the mould in flat 2; the model
        // passed `other`, the ticket is filed `cleaning`, and he was told there
        // was nothing while 255-1341-26 was in the rows read. The 19 Aug rule
        // (a neighbour's ticket is a count, never a description) is about the
        // building; a flat's own requests are the caller's. So with a flat
        // given, an empty split hands back the flat's requests, flagged, and
        // the agent finds the one meant by its description.
        if (unit && type && !mine.length && all.length) {
          mine = all;
          typeUnmatched = true;
        }
        othersInBuilding = all.length - mine.length;
        // Nothing was named to match on, so there is no way to tell the
        // caller's request from a neighbour's. The agent asks what it was
        // about; see `identify_needed` below. A flat given is something named
        // (5 Oct): its requests are the caller's.
        namedNothing = !type && !unit && all.length > 1;
        rows = mine.slice(0, unit && !typeUnmatched ? 3 : 8);

        // A loose match can span two buildings — "Herzl" is Herzl 14 and
        // Herzl 22. Reading one building's requests to somebody standing in
        // the other is worse than asking which they meant, so this says so
        // rather than guessing. Named for the agent; the resident just gets
        // asked a question.
        const names = [...new Set((rows ?? []).map((r) => String(r.building)))];
        if (names.length > 1) {
          return { ok: true, found: 0, ambiguous_building: true, buildings: names };
        }
      }
    }

    return {
      ok: true,
      found: rows?.length ?? 0,
      as_of: "live", // our own system of record, not a nightly export
      // A count, deliberately. Decided 19 Aug: the agent may say how many
      // requests are open in a building and may not say what any of them is.
      // Somebody who names a street is not thereby entitled to their
      // neighbours' business.
      other_open: othersInBuilding,
      // 19 Oct: found by the number they write from, nothing asked.
      by_phone: byPhone || undefined,
      // "No open requests" and "I did not recognize that address" are
      // different answers, and only the caller's building being resolvable
      // separates them. Set only when a building was given, did not resolve
      // (Latin spelling, unmanaged street), and nothing matched anyway.
      building_unrecognized:
        (typeof buildingUnrecognized !== "undefined" && buildingUnrecognized &&
         !(rows?.length)) || undefined,
      // The caller gave a building and named no fault, so nothing here can be
      // attributed to them. Descriptions are withheld and the agent asks what
      // it was about rather than reading the list.
      identify_needed: namedNothing || undefined,
      type_unmatched: typeUnmatched || undefined,
      open_total: openTotal,
      note: [
        typeUnmatched
          ? "The category you passed matched none of " + (byPhone ? "their" : "this flat's") +
            " requests, so these are all of them, newest first. Find the one the resident means " +
            "by its description; if none fits, ask him."
          : "",
        openTotal
          ? "The resident has " + openTotal + " open tickets " +
            (openOfKind ? "of the kind asked about" : "in all") + ", more than are listed here. " +
            "When you say what is open, give that number, and say these are the newest."
          : "",
      ].filter(Boolean).join(" ") || undefined,
      requests: (rows ?? []).map((r) => ({
        reference: r.reference,
        status: r.status, // open | in_progress | resolved | cancelled
        type: namedNothing ? undefined : r.type,
        urgency: namedNothing ? undefined : r.urgency,
        opened: String(r.created_at).slice(0, 10),
        last_update: String(r.updated_at).slice(0, 10),
        description: namedNothing
          ? undefined
          : (r.description ? String(r.description).slice(0, 200) : null),
      })),
    };
  },

  /**
   * How much does this apartment owe. Read-only: amounts and months, nothing
   * that moves money — payments, receipts and disputes stay with the team.
   *
   * IDENTITY, ON CHAT, IS TWO FACTS OR NOTHING (asked for 13 Aug)
   * PRD §13 #1 — prove who is asking before money is read out — was open until
   * now, and the demo posture was to answer whoever asked. On chat it no longer
   * is. A resident who wants a balance gives a full name *and* a phone number,
   * and the two have to land on the same record before a single shekel is read
   * back.
   *
   * What that closes: a name on its own, and a building with an apartment
   * number on its own, were both enough. Both are things a neighbour knows. So
   * were they enough for anyone who found the WhatsApp number — the bot would
   * read out a stranger's debt to whoever typed their name.
   *
   * The envelope number is no longer a shortcut past the question either. It
   * is a good signal and it is not proof: a handset gets lent, sold and shared,
   * and answering it silently means the bot never asks anybody anything. One
   * rule, no exception — an exception here is how the whole gate gets skipped.
   *
   * The two failures are told apart for the agent and not for the resident.
   * `need_identity` means it has not asked yet; `identity_failed` means the
   * pair did not match, and says nothing about *which* half was wrong. Telling
   * a caller their name was right but the number was not turns this into a
   * machine for testing guesses.
   *
   * On voice, nothing changes here. The debt agent dials a known resident and
   * `ctx.residentId` is already the answer; inbound identity is its own
   * problem and not this one.
   *
   * SINCE MIGRATION 012, DEBT BELONGS TO AN APARTMENT
   * How the caller was identified decides what they are told. Identified by
   * building+apartment, the answer covers that apartment only. Identified by
   * their phone or their name, it covers everything they own, with
   * `owed_apartments` splitting it — because an owner of three flats asking
   * "how much do I owe" means all three, and the same owner asking about 601
   * does not.
   */
  async get_balance(args, ctx) {
    const fields = "id,full_name,building,unit";
    let resident: any = null;
    // Set only when the caller identified themselves *by apartment*. Then the
    // answer is about that apartment and no other — an owner of three flats
    // asking about 601 must not be read the total for all three.
    let askedUnit: string | null = null;
    // The flat, when the caller named it by building and number (the phone line): its open month is
    // the flat's, whichever of its rows was found (29 Nov, openThisMonth).
    let namedFlat: { address: string; unit: string } | null = null;

    if (channel(ctx) === "whatsapp") {
      // 29 Oct (the owner: "i thought we have auto recognition", then "go"; live with section 6):
      // the number the message came from, on file for one resident, is that
      // resident, as for the payment link and a ticket. A typed number is read only when it is
      // another one.
      const sender = reporterPhone(ctx);
      const typed = typedPhoneOf(args?.phone);
      if (sender && (!typed || typed === sender)) {
        const { data: own } = await db.from("residents").select(fields)
          .eq("phone", sender).maybeSingle();
        if (own) {
          resident = own;
          askedUnit = unitOf(args?.unit);
        }
      }
    }
    if (!resident && channel(ctx) === "whatsapp") {
      const given = String(args?.name ?? "").trim();
      const phone = typedPhoneOf(args?.phone);
      if (!given || !phone) {
        return {
          ok: true,
          found: 0,
          need_identity: true,
          missing: [!given ? "name" : null, !phone ? "phone" : null].filter(Boolean),
        };
      }
      const { data } = await db.from("residents").select(fields)
        .eq("phone", phone).maybeSingle();
      // One flag for both halves. See the note above: a per-half answer is an
      // oracle, and an oracle plus a list of surnames is a search.
      if (!data || !sameNameAnyScript(data.full_name, given)) {
        return { ok: true, found: 0, identity_failed: true };
      }
      resident = data;
      // An apartment named alongside the identification still narrows the
      // answer, exactly as it did before — but now only among the flats this
      // verified resident actually owns, because the charge query is already
      // filtered by their id.
      askedUnit = unitOf(args?.unit);
    }
    if (!resident && ctx.residentId) {
      const { data } = await db.from("residents").select(fields)
        .eq("id", ctx.residentId).maybeSingle();
      resident = data;
    }
    if (!resident) {
      const building = String(args?.building ?? "").trim();
      const unit = String(args?.unit ?? "").trim();
      if (building && unit) {
        // 4 Oct: the building as said, then as the building list knows it.
        // `residents.building` is the list's full address, city included
        // ("בר כוכבא 23, תל אביב - יפו"), and this compared letter for letter,
        // so "בר כוכבא 23" -- what a caller says, and what the tool's own text
        // invites -- found nothing, and the agent told the caller a zero.
        // get_request_status resolves the same words through matchBuilding();
        // now this does too. The words as given are tried first, so a lookup
        // that matched before still finds the same rows.
        let where = building;
        let rows = await flatResidents(where, unit);
        if (!rows.length) {
          const mb = await matchBuilding(building);
          if (mb.status === "found" && String(mb.building.address) !== building) {
            where = String(mb.building.address);
            rows = await flatResidents(where, unit);
          }
        }
        resident = await owingFirst(rows, unit);
        if (resident) {
          askedUnit = unit;
          namedFlat = { address: where, unit };
        }

        // `residents.unit` names only ONE of an owner's flats — since
        // migration 012 the apartment that owes lives on the charge. So a
        // caller from the second flat is absent from the lookup above and has
        // to be found through their debt instead. Without this, the owner of
        // 601 and 103 is reachable as 103 and invisible as 601.
        if (!resident) {
          const { data: viaCharge } = await db.from("charges")
            .select("unit,residents!inner(id,full_name,building,unit)")
            .eq("unit", unit).eq("residents.building", where).limit(1);
          const hit: any = viaCharge?.[0]?.residents ?? null;
          if (hit) {
            resident = hit;
            askedUnit = unit;
            namedFlat = { address: where, unit };
          }
        }
      }
    }
    if (!resident) {
      const name = String(args?.name ?? "").trim();
      if (name.length >= 2) {
        const { data } = await db.from("residents").select(fields)
          .ilike("full_name", "%" + name + "%").limit(2);
        if (data && data.length > 1) return { ok: true, found: 0, ambiguous_name: true, note: NO_BALANCE_READ };
        resident = data?.[0] ?? null;
      }
    }
    if (!resident) return { ok: true, found: 0, note: NO_BALANCE_READ };

    // A flat named by its building and number is answered for the whole flat (10 Dec): since the split
    // its monthly payment and its special payments can be on two people, the renter and an owner, and
    // the one found above holds one of them. So its rows on any phone, by its OXS id, come with theirs.
    let flatRef: string | null = null;
    if (namedFlat) {
      const { data: hit } = await db.from("oxs_debt_flats").select("apartment_ref")
        .eq("address", namedFlat.address).eq("number", namedFlat.unit).limit(2);
      const ref = hit?.length === 1 ? String(hit[0].apartment_ref ?? "") : "";
      if (/^[A-Za-z0-9_-]+$/.test(ref)) flatRef = ref;
    }
    let q = db
      .from("charges")
      .select("period,amount,status,unit,kind,label");
    q = flatRef ? q.or(`resident_id.eq.${resident.id},apartment_ref.eq.${flatRef}`) : q.eq("resident_id", resident.id);
    if (askedUnit !== null) q = q.eq("unit", askedUnit);
    const { data: charges, error } = await q.order("period", { ascending: true, nullsFirst: false });
    if (error) return { ok: false, error: error.message };

    // THIS MONTH, WHEN IT IS STILL OPEN (29 Nov; Yariv: a tenant was told "אין לך חוב כרגע והכול
    // מאופס" while OXS showed her November open). The tenant is answered from OXS's payments screen,
    // where this month is open until paid. Since 7 Dec charges hold this month too for a flat with
    // late months (itemsOf), and `listed` below keeps it from being counted twice; openThisMonth still
    // adds it for a flat that owes only this month, which the sync does not write. Not on a call we
    // placed: the debt agent's figures are the Dialer's, which now include this month from charges.
    const unpaid = (charges ?? []).filter((c) => c.status === "unpaid");
    const thisMonth = dialled(ctx) ? [] : await openNow(resident.id, askedUnit, namedFlat);
    const listed = new Set(unpaid.filter((c) => c.kind !== "special")
      .map((c) => `${c.unit}|${String(c.period).slice(0, 7)}`));
    const owed = [
      ...unpaid,
      ...thisMonth.filter((o) => !listed.has(`${o.unit}|${o.period}`)).map((o) => ({
        period: `${o.period}-01`, amount: o.amount, status: "unpaid", unit: o.unit, kind: "monthly", label: null,
      })),
    ];
    const nowPeriod = thisMonth[0]?.period ?? null;
    // Feature 24 (25 Nov): charges are OXS's own debt, and a special payment (תשלום מיוחד: a
    // renovation, a reserve fund) has no month. It is listed by its name, never read as a month.
    const monthly = owed.filter((c) => c.kind !== "special");
    const special = owed.filter((c) => c.kind === "special");

    // Months are summed across apartments rather than listed twice. An owner of
    // two flats owing April on both owes April once, for the sum — "April, and
    // also April" is not a sentence anybody should hear read back to them.
    const byMonth = new Map<string, number>();
    for (const c of monthly) {
      const p = String(c.period).slice(0, 7);
      byMonth.set(p, (byMonth.get(p) ?? 0) + Number(c.amount));
    }

    // The per-apartment split, and only when there is one to make. A single
    // apartment is the overwhelming majority — 117 of 119 — and an extra array
    // on every answer is one more thing for the model to read out unasked.
    const units = [...new Set(owed.map((c) => String(c.unit)))];
    const byApartment = units.length > 1
      ? units.map((u) => ({
        unit: u,
        total: owed.filter((c) => String(c.unit) === u)
          .reduce((s, c) => s + Number(c.amount), 0),
        months: monthly.filter((c) => String(c.unit) === u)
          .map((c) => String(c.period).slice(0, 7)),
      }))
      : undefined;

    return {
      ok: true,
      found: 1,
      resident: resident.full_name,
      building: resident.building,
      // The apartment asked about; or the only one that owes; or null when
      // several do, which is the signal to use owed_apartments rather than
      // naming a flat the caller did not mention.
      unit: askedUnit ?? (units.length === 1 ? units[0] : null),
      owed_total: owed.reduce((s, c) => s + Number(c.amount), 0),
      // `this_month`: the month OXS's payments screen shows open now, which is not late yet.
      owed_months: [...byMonth].map(([period, amount]) => ({
        period, amount, ...(period === nowPeriod ? { this_month: true } : {}),
      })),
      // Absent when there is none, so a balance with no special payment reads exactly as before.
      owed_special: special.length
        ? special.map((c) => ({ label: String(c.label ?? "").trim() || "תשלום מיוחד", amount: Number(c.amount),
                                unit: String(c.unit ?? "") }))
        : undefined,
      owed_apartments: byApartment,
      // Disputed and pending rows are facts the agent should not hide behind
      // a clean zero — "in review with the team" is the truthful phrasing.
      in_review: (charges ?? [])
        .filter((c) => c.status === "disputed" || c.status === "pending_charge")
        .map((c) => c.kind === "special"
          ? { label: String(c.label ?? "").trim() || "תשלום מיוחד", status: c.status }
          : { period: String(c.period).slice(0, 7), status: c.status }),
    };
  },

  /**
   * A maintenance issue raised during a debt call, and the whole job of the
   * inbound intake agent. Acceptance criterion 7 is zero silent drops, so this
   * writes a real requests row and hands back the real reference — the agent is
   * forbidden from inventing one.
   */
  async open_request(args, ctx) {
    if (!args?.description) return { ok: false, error: "description is required" };

    // Context first, arguments second — the same order n8n uses, and the
    // asymmetry documented in vapi_tools.py LOCATION. Outbound, the building is
    // a fact attached to the call and the model may not overwrite it. Inbound
    // there is no caller ID and no lookup, so the only source is what the caller
    // just said, and these arguments are it.
    //
    // This read `ctx.building ?? ""` until 8 Aug, which is correct outbound and
    // silently wrong inbound: every intake ticket would have carried an empty
    // building while the agent read a reference number back to the caller.
    // 19 Aug: `ctx.building` now only counts on a call we placed — see
    // `dialled`. The comment above was right about the intent and the code did
    // not enforce it: nothing checked that the context belonged to this caller.
    const said = (dialled(ctx) ? ctx.building : "") || args?.building || "";
    // A TICKET ABOUT MONEY IS FILED AS ONE, whatever the agent called it (23 Dec). A debt call's question about a
    // special payment came in as `complaint` and went into OXS with the faults; the type is what keeps a ticket out
    // of OXS (oxsMirrorAllowed) and pages Collections (tellCollections). The rule is isMoneyTicket, teamnote.ts.
    const type = isMoneyTicket(args?.type, args?.description) ? "payment" : args?.type ?? "other";

    // The address as WE write it, when what was said resolves to a building we
    // manage. Added 13 Aug alongside `verify_address`.
    //
    // Until 16 Sep this refused on WhatsApp only: voice agents were never
    // taught to verify first, and rejecting an unresolvable building would
    // have silently dropped inbound voice tickets, so an unresolved voice
    // building filed as said, for a person to read. The client's review of
    // 15 Sep asked for the opposite ("we do not manage this building"), and
    // the silent-drop worry is answered the way it was on chat: the result
    // carries the reason, and the inbound tool text says what to do with
    // each one, including one re-ask for a street the transcriber may have
    // misheard. So the gate is now "the building came from the caller's
    // words" -- every channel that is not a call we placed. A dialled call
    // (the debt agent) carries the building as a fact and is untouched.
    //
    // On WHATSAPP this has refused since 23 Aug. The chat bot was taught a
    // two-step dance — verify_address, then open_request, then answer — and
    // the field test showed the model simply does not chain: five live runs,
    // zero second calls, three invented references read to residents.
    // Sequencing that must always happen belongs in code, not in a model's
    // discipline, so the verification now lives HERE: one tool call, nothing
    // to chain. An address that does not resolve returns the same refusal
    // vocabulary `verify_address` speaks — the prompt already knows how to
    // relay every reason — and no ticket is filed, because a ticket against a
    // building we do not manage is staff time spent on something that does
    // not exist.
    //
    // The canonical form matters even when it changes nothing else, because
    // the duplicate guard below matches on `building` as a string. Two
    // reports of one lobby leak written `יואב 14` and `רחוב יואב 14 רמת גן`
    // are two buildings to that guard and one building to everybody else, so
    // the second report would mint a second ticket and dispatch a second van.
    const m = await matchBuilding(said);
    // FEATURE 17 (22 Oct): a building nobody has named yet waits behind the
    // name, so the reporter is asked who they are before where they are
    // (Homies' spec, section 1). A building that WAS named and is not ours is
    // still said first: nobody is asked for a name for a ticket that cannot
    // open.
    let noBuildingYet: Record<string, unknown> | null = null;
    if (!dialled(ctx) && m.status !== "found") {
      // AN INVENTED BUILDING IS A MISSING ONE (27 Sep). The chat model called
      // this with `building: "בניין מגורים"` -- "residential building", a
      // placeholder it made up to have something to pass -- and got
      // `street_unknown`, which tells it the resident named a street we do not
      // manage. Nobody named anything. With no digit anywhere and not a Latin
      // street (that one keeps its own hint), nothing that could be an address
      // was given, and the honest reason is that we still need one. A managed
      // street typed without its number never gets here: matchBuilding answers
      // it with need_number.
      const invented = m.status === "street_unknown" && !/\d/.test(String(said))
        && !latinStreet(said);
      if (m.status === "street_unknown" || m.status === "empty") {
        const need = m.status === "empty" || invented;
        const refusal = {
          ok: true, opened: false, building_found: false,
          reason: need ? "need_building" : "street_unknown",
          ...(m.status === "street_unknown" && latinStreet(said) ? { hint: LATIN_HINT } : {}),
          ...(need && channel(ctx) === "whatsapp" ? { note: ASK_WHERE } : {}),
          ...(!need && !latinStreet(said) ? { note: OTHER_ADDRESS } : {}),
        };
        if (!need) return refusal;
        noBuildingYet = refusal;
      } else if (m.status === "need_number" || m.status === "number_off_street") {
        return {
          ok: true, opened: false, building_found: false,
          reason: m.status === "need_number" ? "need_number" : "number_not_on_street",
          ...(m.status === "need_number" ? { street: m.street.street } : { note: OTHER_ADDRESS }),
          ...(m.status === "need_number" && channel(ctx) === "whatsapp" ? { note: ASK_WHERE } : {}),
        };
      } else {
        return {
          ok: true, opened: false, building_found: false, reason: "ambiguous",
          candidates: m.candidates.map((b: any) => b.address).slice(0, 5),
        };
      }
    }

    // WHO IS REPORTING (feature 17, 22 Oct). No ticket without the name of the
    // person reporting and a number to call them back (the owner: "before we
    // can open a ticket we should include the name"). The prompt asks; this
    // makes it true, because a rule a model must remember is a rule it drops
    // (23 Aug: five runs, zero chained calls). Switched per channel by
    // NAME_REQUIRED_CHANNELS, so an agent whose tool cannot send a name yet is
    // never refused forever. A call we placed already knows who it rang.
    //
    // ON WHATSAPP, THE NAME ON FILE FOR THE SENDER'S NUMBER (30 Oct). The
    // owner's WhatsApp tickets carried no name: that tool sent none, nothing filled
    // it, and the gate was on for voice only (0 of 2 since 22 Oct, against 7 of 9
    // calls). The owner: "we need to include the name in that". The number finds
    // the resident rows the way `Who is writing?` does, so a tenant on file is never
    // asked. A name they gave still comes first, unless it is part of the one on
    // file ("אסף" of "אסף קליקס", the first name the bot is shown), where the
    // record's full name is the better one.
    const given = reporterNameOf(args?.reporter_name);
    const onFile = channel(ctx) === "whatsapp" ? await nameOnFile(reporterPhone(ctx)) : null;
    const reporterName = (onFile && (!given || onFile.includes(given)) ? onFile : given)
      ?? (dialled(ctx) ? await residentName(ctx.residentId) : null);
    const givenPhone = phoneOf(args?.reporter_phone);
    // An emergency on WhatsApp opens at once, name or not: opening the ticket is
    // the one thing we do in an emergency (the owner, 6 Oct). The name can follow.
    const urgentChat = channel(ctx) === "whatsapp" && urgency(args?.urgency) === "emergency";
    const missing = urgentChat ? null : ticketGate({
      channel: channel(ctx),
      dialled: dialled(ctx),
      enforced: requiredChannels(Deno.env.get("NAME_REQUIRED_CHANNELS")),
      name: reporterName,
      nameDeclined: flagOf(args?.name_declined),
      phone: reporterPhone(ctx) ?? givenPhone,
      phoneDeclined: flagOf(args?.phone_declined),
    });
    if (missing) return { ok: true, opened: false, reason: missing };
    if (noBuildingYet) return noBuildingYet;

    const building = (m.status === "found" ? String(m.building.address) : "") || said;

    // ctx first, argument second — outbound the apartment is a fact attached to
    // the call and the model may not overwrite it.
    //
    // Since feature 14 there is a third case: a call covering SEVERAL
    // apartments, where the view deliberately sends `unit` empty because no
    // single value is true. Then the only source is what the resident just said,
    // and it is checked against the apartments actually on the call — a flat
    // that is not one of theirs is dropped to null, which files the ticket for a
    // person to read rather than dispatching a technician to a guess.
    // 19 Aug, same gate as the building above: an apartment attached to a call
    // we did not place is not this caller's apartment.
    let unit = dialled(ctx) ? unitOf(ctx.unit) : null;
    if (!unit) {
      const said = unitOf(args?.unit);
      const known = new Set(ctx.charges.map((c) => c.unit).filter(Boolean));
      unit = said && (known.size === 0 || known.has(said)) ? said : null;
    }

    // WHERE THE PERSON LIVES, which is not where the fault is (13 Aug).
    //
    // The chat bot now asks for a building and an apartment on every report,
    // including a lobby leak, because it is asking WHO IS THIS — there is no
    // caller ID on chat and until now nothing ever looked the sender up, so a
    // WhatsApp ticket carried no resident at all.
    //
    // That is not a reversal of the lift rule from 8 Aug. `unit` still means
    // where the fault is and stays null for common property, so every query
    // that finds common-area faults with `unit is null` keeps working and the
    // duplicate guard still groups two reports of one lobby leak. The
    // reporter's flat goes in its own column.
    //
    // `fault_location` is the one distinction the model has to make, and it
    // already had to make it — it used to express it by omitting `unit`, which
    // is the kind of implicit branch this file has been burned by before. Said
    // out loud it can at least be checked: anything that is not the string
    // "apartment" is treated as common property, because a fault wrongly filed
    // as common gets read by a person, and one wrongly pinned to a flat sends a
    // technician to knock on a stranger's door.
    //
    // A PAYMENT TICKET IS THE RESIDENT'S OWN FLAT (15 Sep, migration 031).
    // The apartment/common distinction is about where a FAULT is; a resident
    // who wants to pay has no fault location, and the model may well leave
    // `fault_location` empty or say "common" -- so the reporter's unit is kept
    // whatever it says. The collections side needs the flat, not a building.
    const reportedUnit = unitOf(args?.reporter_unit);
    if (reportedUnit && type !== "payment" && String(args?.fault_location ?? "") !== "apartment") {
      unit = null;
    } else if (reportedUnit && !unit) {
      unit = reportedUnit;
    }

    // THE REPORTER'S FLAT FROM OUR RECORDS (27 Sep, owner's decision), when a
    // WhatsApp sender did not say it -- see flatOnFile() for the conditions.
    // Placed AFTER the unit logic above on purpose: this names WHO reported,
    // never where the fault is, so `unit` (the fault's flat) is decided
    // without it exactly as before. WhatsApp only: inbound voice is not
    // "dialled" either, but its tool has `unit` and no `reporter_unit`, and a
    // flat pulled from a demo page's invented caller number is the 19 Aug bug
    // `dialled()` exists to prevent. When the resident DID say a flat and it is
    // the one on file, the phone-matched row is still preferred as the ticket's
    // resident: it is the person who wrote, not whichever row a building+flat
    // lookup meets first.
    let reporterFlat = reportedUnit;
    let reporterId: string | null = null;
    if (channel(ctx) === "whatsapp" && m.status === "found") {
      const known = await flatOnFile(reporterPhone(ctx), String(m.building.id));
      if (known && (!reporterFlat || reporterFlat === known.unit)) {
        reporterFlat = known.unit;
        reporterId = known.id;
      }
    }

    // Collections hears of a ticket about money by itself (23 Dec), after the tool has answered.
    const tell = (reference: string) => background(tellCollections(ctx, {
      reference: String(reference), description: String(args.description), building, unit: unit ?? reporterFlat,
      name: reporterName, phone: reporterPhone(ctx) ?? givenPhone,
      owed: dialled(ctx) ? Number(ctx.amount) || ctx.charges.reduce((s, c) => s + (Number(c.amount) || 0), 0) : 0,
    }));

    // --- The duplicate guard ------------------------------------------------
    //
    // Same place, same kind of fault, still open, opened in the last 30 minutes
    // → hand back the reference that already exists instead of minting a second
    // one. The resident is told about their ticket either way and cannot tell
    // the difference; the difference is that a technician is not dispatched
    // twice to one leak.
    //
    // Three ways this happens and none of them are the resident being careless:
    // Meta retries a webhook that was slow to answer, a caller repeats
    // themselves when the line is bad, and a resident who has heard nothing for
    // an hour reports the same thing again. Only the first is a true duplicate
    // in the technical sense; all three should produce one ticket.
    //
    // It is deliberately NOT keyed on the description. Two people describing
    // one lobby leak will not phrase it the same way, and a substring match on
    // free text is exactly the kind of clever that fails silently at 3am.
    // Place plus type is coarse, and coarse is the safe direction: the failure
    // mode is a second genuine fault of the same kind in the same lobby inside
    // half an hour getting attached to the first, which a human reading the
    // ticket will catch. The opposite failure — two tickets, two vans — costs
    // real money and looks incompetent to the resident.
    //
    // 30 minutes, not 24 hours, because "the leak is back" the next morning is
    // a new fact and deserves its own row.
    // A COMPLAINT IS NEVER A DUPLICATE, and this guard would eat it.
    //
    // Everything above is reasoning about a FAULT: one leak, one van, and a
    // second report of it is the same physical thing. A complaint is not a
    // thing in a building, it is a person's account of one — so two complaints
    // from one building inside half an hour are two people, not one event, and
    // "place plus type" collides on every single one of them (they share a
    // type by definition and a common-area complaint has no unit either).
    //
    // Caught within the hour of complaints becoming a ticket type on 25 Aug:
    // a cleaning complaint and a noise complaint, same building, minutes
    // apart. The second was swallowed into the first and its author was read
    // back a reference to somebody else's complaint, with their own never
    // written down. There is no cost on the other side to weigh against that
    // — nobody is dispatched twice for a complaint.
    //
    // What a run gets when its ticket already exists: from the guard just
    // below, or, when two runs pass the guard together, from the lock at the
    // insert (4 Dec, further down). One answer either way.
    const foldInto = async (dupeRow: { id: string; reference: string; description: string | null }) => {
      // A second report of one fault inside the window often carries NEW
      // FACTS. 27 Aug, live: "תקלה במעלית" came back twenty minutes later as
      // "נתקעת בין קומות, כבר חודשיים, ביקשתי כמה פעמים" — and the guard
      // handed back the old reference and dropped all of it, leaving the
      // ticket as thin as its first phrasing. Same convention as
      // add_request_detail: append with " | ", never replace, and skip when
      // the second report carries the same words (a retried webhook does).
      const fresh = String(args.description).trim();
      const held = String(dupeRow.description ?? "");
      if (fresh && !held.includes(fresh)) {
        await db.from("requests")
          .update({ description: held ? held + " | " + fresh : fresh })
          .eq("id", dupeRow.id);
        // The new facts reach its OXS call too, when it has one (28 Nov).
        oxsNotesLater(dupeRow.id, ctx);
        // And Collections, for a money matter raised again on the phone. In the chat they read it themselves.
        if (type === "payment" && channel(ctx) !== "whatsapp") tell(dupeRow.reference);
      }
      // 5 Nov, live (execution 155838): with a fresh memory, the bot got
      // `duplicate: true` back and still wrote "פתחתי קריאה … 255-1391-26",
      // the 10:39 ticket. Nothing it reads says what `duplicate` means. On
      // WhatsApp the answer now says it in fields that cannot read as an
      // opening; the phone agent is untouched (chatbot first, the owner).
      return withSpoken({
        ok: true, reference: dupeRow.reference, duplicate: true,
        ...(channel(ctx) === "whatsapp" ? { already_open: true, opened_now: false } : {}),
      });
    };
    if (type !== "complaint") {
    const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    let dupeQuery = db
      .from("requests")
      .select("id,reference,description,urgency")
      .eq("building", building)
      .eq("type", type)
      .gte("created_at", since)
      .in("status", ["open", "in_progress", "needs_review"])
      .order("created_at", { ascending: false })
      .limit(1);
    // .eq() never matches NULL in Postgres, so a common-area fault — which has
    // no unit — has to be asked for with .is(), or the guard silently never
    // fires on exactly the tickets most likely to be reported twice.
    dupeQuery = unit === null ? dupeQuery.is("unit", null) : dupeQuery.eq("unit", unit);

    const { data: existing } = await dupeQuery;
    // AN EMERGENCY IS NEVER FOLDED INTO A TICKET THAT IS NOT ONE (5 Oct, live).
    // Water dripping onto a stairwell light came back as the intercom ticket
    // opened 25 minutes earlier -- both `electrical`, common area -- so no
    // emergency ticket existed, the leak was one line on a routine ticket, and
    // the resident was read the intercom's number as "the emergency ticket".
    // Opening the ticket is the one thing we do in an emergency (owner, 6 Oct),
    // so it gets its own row and its own urgency. Two reports of one emergency
    // still fold together.
    const folds = !(urgency(args?.urgency) === "emergency" && existing?.[0]?.urgency !== "emergency");
    if (existing && existing.length && folds) return await foldInto(existing[0]);
    }

    // Who this is, when the call did not already say. Outbound we dialled them
    // and `ctx.residentId` is the answer; on chat nothing has ever looked the
    // sender up, and now the verified building+flat can. Best-effort on purpose:
    // a flat with no phone number on file has no `residents` row at all, which
    // is exactly why `reported_unit` is stored separately rather than being
    // reduced to this lookup.
    let residentId = ctx.residentId || reporterId;
    if (!residentId && reporterFlat && building) {
      const { data: who } = await db.from("residents").select("id")
        .eq("building", building).eq("unit", reporterFlat).limit(1);
      residentId = who?.[0]?.id ?? null;
    }

    // --- Finish the emergency stub rather than write beside it --------------
    //
    // An emergency hands over BEFORE it asks where the resident is — that is
    // the whole point of the rule, and it means the backstop's `needs_review`
    // row already exists by the time the address arrives and this runs. Two
    // rows for one incident is the obvious next bug, and the duplicate guard
    // above cannot catch it: the stub has no type and usually no building,
    // which are the two columns that guard matches on.
    //
    // So the stub is completed in place and keeps its reference. The resident
    // is read back the number their emergency already has, the team sees one
    // ticket that grew details instead of a fragment beside a real one, and
    // nothing has to be reconciled later.
    //
    // Scoped by the marker the backstop writes and nothing else does. Matching
    // on the row's shape — no type, needs_review, emergency — would also catch
    // a genuinely separate emergency ticket somebody had filed by hand.
    //
    // Never by a ticket about money (23 Dec): that is another matter, and it does not go into OXS, so it would
    // take the emergency out of there with it.
    const iid = await interactionId(ctx);
    let stub: any = null;
    if (iid && type !== "payment") {
      const { data: found } = await db.from("requests")
        .select("id,reference,description")
        .eq("interaction_id", iid)
        .eq("oxs_ref", "partial:emergency_transfer")
        .eq("status", "needs_review")
        .limit(1);
      stub = found?.[0] ?? null;
    }

    if (stub) {
      // Append, never replace — the same convention as the duplicate guard and
      // add_request_detail. The stub's description is what the resident said
      // while they were frightened, and it is the only account of the moment
      // the emergency was live; the fuller description that arrives afterwards
      // is worth more but does not supersede it.
      const fresh = String(args.description).trim();
      const held = String(stub.description ?? "");
      const merged = !fresh || held.includes(fresh)
        ? held
        : (held ? held + " | " + fresh : fresh);
      const { error: upErr } = await db.from("requests")
        .update({
          resident_id: residentId,
          type,
          description: merged,
          building,
          unit,
          reported_unit: reporterFlat,
          reported_by_name: reporterName,
          ...(givenPhone && !reporterPhone(ctx) ? { reported_by_phone: givenPhone } : {}),
          // Stays `emergency` however this call rates it. The urgency was set
          // by somebody in trouble, and a later, calmer sentence describing the
          // same incident must not quietly downgrade it.
          urgency: "emergency",
          // `needs_review` still: nothing about completing the row makes a
          // person's emergency safe to treat as an ordinary open ticket.
          oxs_ref: null,
        })
        .eq("id", stub.id);
      if (upErr) return { ok: false, error: upErr.message };
      if (m.status === "found") {
        await oxsMirror(String(m.building.id), merged, unit, stub.reference, stub.id,
                        reporterPhone(ctx), reporterFlat, building,
                        reporterName, reporterPhone(ctx) ?? givenPhone, type, channel(ctx));
      }
      // The mirror took the whole description; the photos go to its OXS call as files (2 Dec).
      if (await adoptMedia(stub.id, barePhone(ctx))) oxsNotesLater(stub.id, ctx);
      return withSpoken({ ok: true, reference: stub.reference, completed_emergency: true });
    }

    // --- The insert, under a lock (4 Dec) -------------------------------------
    //
    // The guard above reads; the write comes three lookups later. 4 Dec, live:
    // "כן" and then "תודה" eleven seconds apart ran the WhatsApp bot twice, the
    // two runs called this 32 ms apart, both passed the guard, and one lighting
    // fault became 255-1469-26 and 255-1470-26, two calls in OXS.
    // open_request_insert (migration 045) takes a lock on the place and kind,
    // repeats the guard's check and only then writes, so the second run gets
    // the first run's ticket back, the same answer the guard gives. Nothing
    // reaches OXS until a row is really new.
    const { data, error } = await db.rpc("open_request_insert", {
      p_resident_id: residentId ?? null,
      p_interaction_id: iid ?? null,
      p_type: type,
      p_description: String(args.description),
      p_building: building,
      p_unit: unit ?? null,
      p_reported_unit: reporterFlat ?? null,
      p_reported_by_phone: reporterPhone(ctx) ?? givenPhone ?? null,
      p_reported_by_name: reporterName ?? null,
      p_urgency: urgency(args?.urgency),
      p_opened_via: channel(ctx),
    }).single();

    if (error) return { ok: false, error: error.message };
    if (data.duplicate) return await foldInto(data);

    // Into OXS as well, when the building resolved — an unresolved voice
    // building has no OXS id to file against and stays ours-only, for a
    // person to read. Awaited so the Deno runtime cannot cancel it at
    // response time; failures inside are logged and swallowed.
    if (m.status === "found") {
      await oxsMirror(String(m.building.id), String(args.description), unit,
                      data.reference, data.id, reporterPhone(ctx),
                      reporterFlat, building,
                      reporterName, reporterPhone(ctx) ?? givenPhone, type, channel(ctx));
    }
    if (type === "payment") tell(data.reference);

    // The photos this phone sent in the last hour belong to this ticket. The
    // count goes back as a fact the model may use, not a line it must say.
    const adopted = await adoptMedia(data.id, barePhone(ctx));
    // The mirror above took the words; the photos go to the OXS call as files (2 Dec).
    if (adopted) oxsNotesLater(data.id, ctx);
    return withSpoken({
      ok: true,
      reference: data.reference,
      ...(adopted ? { photos_attached: adopted } : {}),
      // 10 Dec: filed on the building as OXS has it, from its second address (addresses.ts).
      ...(m.status === "found" && m.second
        ? { building: building, address_given: secondAddressText(m.second),
            note: secondAddressNote(m.second, building, true) } : {}),
    });
  },

  /**
   * Add to a ticket that already exists.
   *
   * WHY THIS EXISTS AT ALL, GIVEN open_request TAKES A DESCRIPTION
   *
   * The line closes after three minutes with no warning, so the intake prompt
   * has always said: write the row the moment you have a fault and a place, and
   * tidy up afterwards. A perfect conversation with no row is a failed call.
   *
   * That was fine while every ticket was a fault. It is not fine for the ones
   * asked for on 19 Aug — a lost parcel, a CCTV review, a neighbour — where the
   * office cannot act on the first sentence alone and needs what it was, where
   * it was left, and when it was noticed. Asking that BEFORE writing puts the
   * whole ticket behind a question, which is the one ordering that loses calls.
   * So the agent writes, then asks, then adds. Nothing is ever at risk.
   *
   * APPENDS, NEVER REPLACES. The caller's first sentence is the one thing on
   * the row that came out of their mouth unprompted, and an answer to a follow-up
   * does not supersede it. A tool that could overwrite a description would, on a
   * mishearing, quietly delete the only account of the fault anybody has.
   */
  async add_request_detail(args, ctx) {
    const serial = serialOf(args?.reference);
    const detail = String(args?.detail ?? "").trim();
    if (!serial) return { ok: false, error: "no reference" };
    if (!detail) return { ok: false, error: "nothing to add" };

    // Same serial-only match as get_request_status, and for the same reason: a
    // caller says "one thousand and fifty six", not "255-1056-26".
    const { data: rows } = await db
      .from("requests")
      .select("id,reference,description,status,reported_by_phone,resident_id")
      .or(`reference.like.%-${serial}-%,reference.like.%-${serial}`)
      .order("created_at", { ascending: false })
      .limit(1);

    const row = rows?.[0];
    if (!row) return { ok: false, error: "not found" };

    // ON WHATSAPP: THE SENDER'S OWN TICKET, STILL OPEN (29 Oct). The bot got
    // this tool after it twice told the owner it had added their photo and
    // their update to the light ticket with nothing behind either: the only
    // tool it had was a note, which never touches a ticket and was dropped as a
    // duplicate besides (executions 139178, 139189). A serial typed into a chat
    // can be anybody's, so the ticket must be one the sender's number finds, the
    // same two ways get_request_status finds theirs; a neighbour's answers "not
    // found", as if it did not exist. A closed ticket answers `closed`: a line
    // added where nobody reads is the same silent claim, and a fault that is
    // back is a new ticket. The voice agents are not changed.
    const wa = channel(ctx) === "whatsapp";
    if (wa) {
      const mine = reporterPhone(ctx);
      let theirs = !!mine && row.reported_by_phone === mine;
      if (!theirs && mine && row.resident_id) {
        const { data: who } = await db.from("residents").select("id")
          .eq("phone", mine).eq("id", row.resident_id).limit(1);
        theirs = !!who?.length;
      }
      if (!theirs) return { ok: false, error: "not found" };
      if (!["open", "in_progress", "needs_review"].includes(String(row.status))) {
        return { ok: false, error: "closed", reference: row.reference, status: row.status };
      }
    }

    // Already there — a repeated tool call on a retried webhook, or an agent
    // that asked the same question twice. Appending it again gives the office a
    // ticket that stutters.
    const existing = String(row.description ?? "");
    const added = !existing.includes(detail);
    if (added) {
      const { error } = await db
        .from("requests")
        .update({ description: existing ? existing + " | " + detail : detail })
        .eq("id", row.id);
      if (error) return { ok: false, error: error.message };
    }

    // On WhatsApp the photos this number sent in the last hour that are on no
    // ticket yet go on this one, as open_request's do. The count goes back as a
    // fact, and it is the only thing that lets the bot say a photo is on it.
    const photos = wa ? await adoptMedia(row.id, barePhone(ctx)) : 0;
    // Into its OXS call as well, when it has one (28 Nov): Homies' staff work
    // there, and until now what was added after the opening never reached it.
    if (added || photos) oxsNotesLater(row.id, ctx);
    return withSpoken({ ok: true, reference: row.reference, ...(photos ? { photos_attached: photos } : {}) });
  },

  /**
   * The net under the inbound agent: a call that is already failing still leaves
   * a row. Never refuses — a validation error here turns a salvaged call into a
   * lost one, and an empty description is a real answer, because it says the
   * audio was unusable, which is exactly what the row is for.
   *
   * `needs_review` is the status migration 003 added for this, and the reason
   * type/description/building are nullable on that status alone. Captured slots
   * are trustworthy; empty ones were never captured and are never guessed.
   *
   * Was missing from this file until 8 Aug while the live intake assistant
   * carried the tool, so pointing that assistant here would have answered
   * `unknown tool save_partial_request` at the exact moment it was salvaging a
   * call.
   */
  async save_partial_request(args, ctx) {
    const reasons = ["audio", "time_limit", "caller_left"];
    const reason = reasons.includes(args?.reason) ? args.reason : "audio";
    const description = args?.description ? String(args.description) : null;

    const { data, error } = await db
      .from("requests")
      .insert({
        resident_id: ctx.residentId,
        interaction_id: await interactionId(ctx),
        description,
        // WHAT THE CALLER SAID WINS. This read the other way round until 19 Aug
        // — context first, the agent's capture second — and on a web call that
        // meant the demo page's variables. A caller who said "Herzo" and did not
        // know their apartment got a ticket reading Herzl 14, flat 12: an
        // address they never gave, on a row that looks exactly like one they
        // confirmed. Context is right on an OUTBOUND call, where we dialled a
        // known person; it is never right about someone ringing in.
        building: args?.building || (dialled(ctx) ? ctx.building : null) || null,
        unit: unitOf(args?.unit || (dialled(ctx) ? ctx.unit : null)),
        reported_by_phone: ctx.callerPhone,
        urgency: "normal",
        status: "needs_review",
        opened_via: channel(ctx),
        oxs_ref: `partial:${reason}`,
      })
      .select("reference")
      .single();

    // Still ok:true on a failure. The agent is seconds from losing the call and
    // there is nothing useful it can do with the error; the end-of-call report
    // writes its own partial from the transcript regardless.
    return error ? { ok: true } : withSpoken({ ok: true, reference: data.reference });
  },

  /**
   * RETIRED 11 AUG, and no longer offered to the agent. Kept so a stale
   * assistant gets an answer rather than `unknown tool`, and DEFANGED so a stale
   * assistant cannot do what this used to do.
   *
   * It used to set `residents.handed_over = false` and waive the charge, on an
   * unverified verbal claim, made to an automated caller, by somebody with an
   * obvious incentive. That made "this flat was never mine" the sentence that
   * ends any call about money, and it is not a sentence anybody has to prove.
   *
   * Two further reasons it had to go, both structural rather than a judgement
   * about residents. `handed_over` lives on the RESIDENT, so setting it for one
   * flat stopped calls about every other flat that owner holds — the same
   * category error migration 012 fixed for charges. And who holds an apartment
   * is exactly the kind of change CONTEXT.md says becomes staff work rather than
   * an API call; an agent recording it unilaterally is the OXS write-back
   * mistake one layer down.
   *
   * So it now does what the ownership branch does: pauses the apartment and
   * routes it to a person. `pending_charge` is excluded from the queue, so the
   * resident is not rung again next week about something the office is checking,
   * and nothing about the ownership record has moved on their say-so.
   */
  async flag_not_handed_over(args, ctx) {
    if (!ctx.residentId) return { ok: false, error: "no resident on this call" };
    const t = targets(ctx, args);
    if (!t.ok) return { ok: false, error: t.error };

    await db.from("call_outcomes").insert({
      charge_id: t.charges.length === 1 ? t.charges[0].charge_id : null,
      resident_id: ctx.residentId,
      interaction_id: await interactionId(ctx),
      outcome: "transferred",
      transfer_reason: "ownership",
    });
    await setStatus(t.charges, "pending_charge");

    return { ok: true, charges_written: t.charges.length, paused: true };
  },

  /**
   * The transfer itself is Vapi's, configured on the assistant. This records why,
   * so the reason survives even when no rep is free and the transfer fails.
   */
  /**
   * Write the request the WhatsApp model SAID it opened and did not.
   *
   * WHY THIS EXISTS
   * On 20 Aug the bot was given three messages: a leak in the lobby, "yes please
   * open a request", and a building and apartment. It called `verify_address`,
   * got back a real building and a real flat, and then answered:
   *
   *     פתחתי קריאה על הנזילה בלובי, מספר 255-1048-26 — זה עובר לצוות התחזוקה
   *
   * `open_request` was never called. The reference was invented, digit for
   * digit, in the shape this system uses. Nothing was written anywhere.
   *
   * The reply guard in n8n catches the claim — it looks for a reference-shaped
   * string with no `open_request` run behind it — and until now it replaced the
   * message with "I am passing this to the team". That stops the lie and leaves
   * the resident with nothing: no ticket, and a handover that reaches nobody.
   *
   * By that point everything a ticket needs already exists. The address was
   * verified a moment ago, and the fault is sitting in `messages`, which is
   * written for every inbound message before the model ever runs. So this
   * assembles the row from what is on record instead of from what the model
   * claimed, and gives the resident a reference that is real.
   *
   * WHY IT IS `needs_review` AND NOT `open`
   * A normal ticket carries a `type` and a `fault_location` the model chose. A
   * rescued one has neither — nobody classified it — so it is marked for a
   * person rather than dressed up as something an inference produced. Same
   * reasoning as `salvage()` below, and the same status.
   *
   * The description is the resident's own inbound messages, oldest first,
   * joined. Not a summary: nothing here is smart enough to summarise, and this
   * runs precisely when the smart thing has failed.
   */
  async rescue_request(args, ctx) {
    const phone = phoneOf(args?.phone) ?? phoneOf(ctx.callerPhone);
    const rawPhone = String(args?.phone ?? "").trim();
    if (!phone && !rawPhone) return { ok: false, error: "phone is required" };

    const iid = await interactionId(ctx);

    // Never mint a second one. The guard can fire on consecutive turns of the
    // same conversation — a model that invents a reference once will usually do
    // it again on the next message — and a resident describing one leak must
    // not collect a ticket per message.
    //
    // ONLY AGAINST EARLIER RESCUE TICKETS (5 Oct). Matched on the interaction
    // alone, this handed back the phone's newest REAL ticket: on the live run as
    // Assaf Clix the gate's 255-1345-26, opened 14 minutes before, came back for a
    // mould claim, and the bot told him three times that a mould ticket with that
    // number was open. A WhatsApp interaction is one row per phone, so "this
    // conversation's ticket" is every ticket that phone ever opened. The rescue's
    // own rows carry oxs_ref "partial:model_claimed"; nothing else does.
    const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    let dupe = db.from("requests").select("reference")
      .gte("created_at", since)
      .in("status", ["open", "in_progress", "needs_review"])
      .eq("oxs_ref", "partial:model_claimed")
      .order("created_at", { ascending: false }).limit(1);
    dupe = iid ? dupe.eq("interaction_id", iid) : dupe.eq("reported_by_phone", phone);
    const { data: already } = await dupe;
    if (already && already.length) {
      return withSpoken({ ok: true, reference: already[0].reference, duplicate: true });
    }

    // What they actually said. `messages` is written by "Log inbound" before the
    // model runs, so it is on record even on the turn the model went wrong.
    // Both phone spellings are tried: n8n stores what WhatsApp sends (972…),
    // and everything else in this file works in E.164 (+972…).
    const spellings = [...new Set([phone, rawPhone].filter(Boolean))];
    const { data: msgs } = await db.from("messages")
      .select("body,created_at")
      .in("phone", spellings)
      .eq("direction", "inbound")
      .order("created_at", { ascending: false })
      .limit(12);

    const said = (msgs ?? [])
      .map((m: any) => String(m?.body ?? "").trim())
      .filter(Boolean)
      .reverse();
    if (!said.length && !args?.description) {
      return { ok: false, error: "nothing on record to write" };
    }
    const description = String(args?.description ?? said.join(" / ")).slice(0, 4000);

    // The building as WE write it. `args.building` is what verify_address just
    // returned and is already canonical; the fallback re-derives it from what
    // was said, which is what happens when the guard fires before any address
    // was verified.
    let building = (await canonicalAddress(args?.building)) || "";
    if (!building) {
      for (const line of said) {
        const m = await matchBuilding(line);
        if (m.status === "ok") { building = (m.building as any)?.address ?? ""; break; }
      }
    }

    const { data, error } = await db.from("requests").insert({
      resident_id: ctx.residentId,
      interaction_id: iid,
      // Null, deliberately: nothing classified this. A guessed category on a
      // rescued row is the same failure that produced it.
      type: null,
      description,
      building: building || null,
      unit: null,
      reported_unit: unitOf(args?.unit),
      reported_by_phone: phone,
      urgency: urgency(args?.urgency),
      status: "needs_review",
      opened_via: channel(ctx),
      oxs_ref: "partial:model_claimed",
    }).select("reference").single();

    return error
      ? { ok: false, error: error.message }
      : { ok: true, reference: data.reference, rescued: true };
  },

  async transfer_to_human(args, ctx) {
    // BOTH agents' vocabularies, because both write to this one column.
    // Kept in step with TRANSFER_REASONS and INTAKE_TRANSFER_REASONS in
    // scripts/vapi_tools.py, and with the CHECK widened in migration 021.
    //
    // Until 20 Aug this list held the debt agent's six and nothing else. The
    // intake agent has been sending `emergency`, `out_of_scope` and
    // `repeated_failure` since the day it shipped; every one of them failed the
    // `includes` test below and was written as `caller_request`. The fallback
    // was there to stop an unstorable value hitting the CHECK constraint and
    // throwing — so it turned a loud failure into a quiet lie, which is the
    // worse of the two. A caller reporting black smoke from a window is on
    // record as somebody who asked to speak to a person.
    //
    // The fallback stays, for a genuinely unknown word. It is no longer load
    // bearing for values this system sends itself.
    //
    // 14 Sep: the team note's reasons name the MATTER (payment, billing,
    // move, contract, quote, other). The WhatsApp bot had been sending them
    // for a day and every one was stored as `caller_request` -- the same
    // quiet lie, one channel over. Migration 030 widened the CHECK.
    //
    // 18 Nov: `bank_transfer` (migration 042). A tenant who wants to pay by
    // bank transfer is passed to collections, who send the account details.
    // On the inbound phone agent the voice note below is posted with THIS
    // reason, so without the word here the note went to Management as
    // "asked for a person" and lost its label and its line for staff.
    const reasons = [
      "hardship", "dispute", "distress", "language", "not_understood",
      "caller_request", "ownership",
      "out_of_scope", "emergency", "repeated_failure",
      "payment", "billing", "move", "contract", "quote", "other",
      "bank_transfer",
    ];
    const reason = reasons.includes(args?.reason) ? args.reason : "caller_request";

    // `ownership` is the one reason that changes anything besides the record:
    // the resident says an apartment is not theirs, or was never handed over.
    // The claim is not acted on — the ownership record is untouched — but the
    // apartment is PAUSED, because the alternative is ringing them again next
    // week about the thing the office has not finished checking.
    //
    // Scoped to the apartment they actually named. A two-flat owner contesting
    // one of them keeps getting called about the other, which is correct: they
    // did not dispute it.
    let paused = 0;
    if (reason === "ownership") {
      const t = targets(ctx, args);
      if (!t.ok) return { ok: false, error: t.error };
      await setStatus(t.charges, "pending_charge");
      paused = t.charges.length;
    }

    const iid = await interactionId(ctx);

    // --- The emergency backstop ---------------------------------------------
    //
    // A TRANSFER IS A NOTE. IT IS NOT A TICKET.
    // Nothing searches call_outcomes, no dashboard lists it, and no technician
    // is dispatched off it. An emergency that produced a transfer and no
    // request has therefore left no record anybody will ever find.
    //
    // On 20 Aug a caller reported what they believed was a fire. The agent
    // behaved sensibly by its own lights — recognised the emergency, said it
    // was bringing in a person, transferred — and never called `open_request`.
    // The `requests` table ended that day empty. The prompt's Emergency section
    // has been rewritten to say write first, then transfer; this is the half
    // that does not depend on the model doing as it is told, which is a lesson
    // this file has now paid for three times.
    //
    // ONLY for `emergency`, deliberately. `out_of_scope` and `caller_request`
    // are cases where minting a ticket is often exactly the wrong move — the
    // office wanted a note, not a work item. Emergency is the one reason where
    // a missing record costs more than a spurious one.
    //
    // Written as `needs_review`, not `open`: nothing here came from a completed
    // intake, so a person reads it before it is treated as a well-formed
    // request. `urgency` is `emergency` so it sorts to the top of whatever they
    // are looking at.
    let emergency_reference: string | null = null;
    if (reason === "emergency" && iid) {
      const prior = await db.from("requests").select("id")
        .eq("interaction_id", iid).limit(1);
      if (!prior.data?.length) {
        // Same asymmetry as open_request: a building attached to a call counts
        // only on a call we placed. Inbound, the argument is the only source.
        const said = (dialled(ctx) ? ctx.building : "") || args?.building || "";
        const building = (await canonicalAddress(said)) || String(said).trim() || null;
        const { data: em } = await db.from("requests").insert({
          resident_id: ctx.residentId,
          interaction_id: iid,
          type: null,
          description: String(args?.description ?? "").trim() ||
            "Emergency transfer with no request opened. The agent did not " +
            "record what was reported; the call recording is the only account.",
          building,
          unit: null,
          reported_by_phone: ctx.callerPhone,
          urgency: "emergency",
          status: "needs_review",
          opened_via: channel(ctx),
          // MARKED, so open_request can finish this row instead of writing a
          // second one. 1 Sep: the WhatsApp bot is now told that handing over
          // does not open a ticket and that it must still open one once the
          // resident is safe — which on an emergency always arrives AFTER this
          // stub exists, because the person comes before the address. Without
          // a marker that would be two rows for one incident, and the
          // duplicate guard cannot catch it: this row has no type and often no
          // building, and that guard matches on exactly those.
          //
          // The other rescue rows already carry a `partial:` marker; this one
          // did not, and identifying it by its shape would have been a guess.
          oxs_ref: "partial:emergency_transfer",
        }).select("reference").single();
        emergency_reference = em?.reference ?? null;
      }
    }

    await db.from("call_outcomes").insert({
      charge_id: ctx.charges.length === 1 ? ctx.charges[0].charge_id : null,
      resident_id: ctx.residentId,
      interaction_id: iid,
      outcome: "transferred",
      transfer_reason: reason,
      posture_reached: args?.posture_reached ?? null,
    });

    // Matches the scoreboard query in 08-instrumentation.
    await db
      .from("interactions")
      .update({ disposition: `transfer:${reason}` })
      .eq("external_call_id", ctx.callId);

    // 14 Sep: on the inbound voice agent the row is not the point; the team
    // is. The note goes out after the writes so a Chatwoot outage can never
    // cost the record, and it is awaited because the isolate may not outlive
    // the response -- the tool is async on Vapi's side, so the caller waits
    // for nothing either way.
    let team_notified: boolean | undefined;
    if (isIntake(ctx)) {
      // Feature 17: the note opens with who called, when they said it.
      const who = reporterNameOf(args?.caller_name);
      try {
        team_notified = await voiceNote({
          call_id: ctx.callId,
          phone: ctx.callerPhone ?? "",
          building: String(args?.building ?? "").trim(),
          unit: String(args?.unit ?? "").trim(),
          identifier: voiceIdentity(ctx.callId),
          label: await voiceLabel(args?.building, args?.unit),
          reason,
          department: String(args?.department ?? "").trim(),
          description: ((who ? who + ": " : "") + String(args?.description ?? "").trim()).slice(0, 500),
          source: "tool",
          name: who ?? "",
        });
      } catch (e) {
        console.error("voice note threw", ctx.callId, String(e));
        team_notified = false;
      }
    } else if (isDebtAgent(ctx)) {
      // 14 Dec (Yariv, on the Dialer's 11:13 UTC call: "איפה הבוט העביר את זה לצוות? למי? איפה?"; the owner: "ok go
      // build it in the sandbox first"): EVERY hand-over of the debt agent pages Collections now. Until today only
      // the two below did, and a flat that is not theirs, a language, distress or a person asked for reached this
      // row and the Calls page only, while the tenant had been told someone would get back to him. The note's
      // reason is one "Hand to a person" words (debtNoteReason), and its text is written from the call
      // (debtNoteText, teamnote.ts); a bank transfer and another way to pay keep their words exactly.
      //
      // 19 Nov (the owner: "ok apply the chatbot rule to the voice agent as well"): the debt agent tells a
      // tenant who wants to pay by bank transfer that a representative from collections will contact them with
      // the account details, so Collections is paged here exactly as for the incoming agent. Later the same
      // day ("apply the card only rule to the voice agents as well", Yariv's rule): cheques, cash or any other
      // way but a card is reason `payment`, told the same way, so it pages Collections too. Its other
      // hand-overs reached only this row and the call list until 14 Dec (above). Its tool has no free text (a
      // spoken-argument risk, vapi_tools.py), so the note is written from the call: the person we rang, the
      // way (a bank transfer, or another way but a card, which the staff ask about when they call), and what is
      // left to pay.
      const who = await residentName(ctx.residentId);
      const building = String(ctx.building ?? "").trim();
      const units = [...new Set(ctx.charges.map((c) => String(c.unit ?? "").trim()).filter(Boolean))];
      const unit = String(args?.unit ?? "").trim() || String(ctx.unit ?? "").trim() || units.join(", ");
      const owed = Number(ctx.amount) || ctx.charges.reduce((s, c) => s + (Number(c.amount) || 0), 0);
      try {
        team_notified = await voiceNote({
          call_id: ctx.callId,
          phone: ctx.callerPhone ?? "",
          building, unit,
          identifier: voiceIdentity(ctx.callId),
          label: await voiceLabel(building, unit),
          reason: debtNoteReason(reason),
          department: "collections",
          description: debtNoteText({ reason, who, owed, unit }).slice(0, 500),
          source: "tool",
          name: who ?? "",
        });
      } catch (e) {
        console.error("voice note threw", ctx.callId, String(e));
        team_notified = false;
      }
    }

    // `emergency_reference` is returned so the agent can read it back if it has
    // not already given one. It is never an error that it exists — the caller
    // is told about their report either way. Spoken form beside it, like every
    // other reference this file returns (14 Sep; it was the one raw one).
    const emergency_reference_spoken = spokenReference(emergency_reference);
    return {
      ok: true, reason, charges_paused: paused, emergency_reference,
      ...(emergency_reference_spoken ? { emergency_reference_spoken } : {}),
      ...(team_notified === undefined ? {} : { team_notified }),
    };
  },

  /**
   * Every call, always — including voicemail, wrong party and no answer.
   * posture_reached is the number worth watching: hot is a floor, so the rate of
   * hot calls is the honest measure of whether the agent is damaging
   * relationships. Nothing else in the system records it.
   */
  async log_call_outcome(args, ctx) {
    const outcomes = [
      "authorized", "promised", "disputed", "refused", "transferred", "voicemail",
      "wrong_party", "not_handed_over", "no_answer", "office_to_contact",
    ];
    if (!outcomes.includes(args?.outcome)) {
      return { ok: false, error: `outcome must be one of: ${outcomes.join(", ")}` };
    }

    // ONE ROW, however many apartments the call covered. An outcome is a fact
    // about the call — it was answered, it went to voicemail, the wrong person
    // picked up — and writing it per charge would put a two-flat owner twice in
    // the dashboard's no-answer list off a single unanswered call. charge_id is
    // kept when there is exactly one it could mean and left null otherwise,
    // rather than pointing at whichever charge happened to sort first.
    const { error } = await db.from("call_outcomes").insert({
      charge_id: ctx.charges.length === 1 ? ctx.charges[0].charge_id : null,
      resident_id: ctx.residentId,
      interaction_id: await interactionId(ctx),
      outcome: args.outcome,
      posture_reached: args?.posture_reached ?? null,
      // 16 Sep: only a transfer has a transfer reason. The open debt fence's
      // first offline runs logged `authorized` with `caller_request` beside it;
      // a stray reason on a paid call is noise in the outcomes report.
      transfer_reason: args?.outcome === "transferred" ? (args?.transfer_reason ?? null) : null,
    });
    if (error) return { ok: false, error: error.message };

    // The attempt counter gates the queue at four, and it is per charge — so
    // EVERY charge on the call is bumped, not just one. Missing the others would
    // leave them at the same count forever: the person view takes the max
    // attempt across the row, so one un-bumped charge is enough to keep the
    // resident in the queue after the fourth call.
    //
    // Properly this belongs to the campaign runner, which knows a call was
    // placed even when the agent never reached this tool; doing it here too is
    // the backstop, not the design.
    await Promise.all(
      ctx.charges.map((c) =>
        db.rpc("bump_charge_attempt", { p_charge_id: c.charge_id }).then(
          () => {},
          () => {}, // the view still works without it; never fail a call over a counter
        )
      ),
    );

    return { ok: true, charges_bumped: ctx.charges.length };
  },

  /**
   * What the record lists for the number this call comes from (10 Dec, role v1 on the phone; the
   * owner: "ok do the phone agent too"). On WhatsApp `Add who` puts it in a bracket under every
   * message (scripts/n8n_whatsapp_role.py); a call has no bracket, so the incoming agent asks this
   * when it matters whether the caller is the flat's renter or its owner, or when he asks how he is
   * registered. Each flat on file for the number and what the person is listed as there
   * (`callerOnFile`, OXS's payerType in `residents.payer_role`).
   *
   * Only the call's own number, as for a standing order (`standingOrderByCall`): a number said on
   * the call is never looked up, so nobody hears what is on file for someone else's. No name: the
   * agent asks for it as it always has. Read-only, no row, no note.
   */
  async caller_on_file(_args, ctx) {
    const phone = ctx.callerPhone;
    if (!phone) return { ok: true, found: false, reason: "no_number" };
    const { data, error } = await db.from("residents").select("building,unit,payer_role")
      .eq("phone", phone).limit(5);
    if (error) return { ok: false, error: error.message };
    return { ok: true, ...callerOnFile(data ?? []) };
  },

  /**
   * What Homies does, for a resident who asks about a service rather than
   * reporting a fault. Read-only, no row, no note.
   *
   * It answers with FACTS, not a sentence to read out: the agents compose their
   * own Hebrew, and a tool that hands them finished prose gets it recited --
   * the player-piano failure the debt prompt was cut in half over on 7 Aug.
   *
   * `found: false` is a real answer and the agents already know what to do with
   * one: say they do not know and offer the office, rather than guess. Prices
   * and opening hours deliberately return nothing; see the SERVICES comment.
   */
  async get_service_info(args, ctx) {
    const topics = findTopics(args?.topic ?? args?.question ?? "");
    if (!topics.length) {
      // 26 Nov: on WhatsApp a question that names no one service gets Homies in
      // general (OVERVIEW), found true, so "what is Homies, what do you do?" is
      // answered rather than sent to the office. Anything the overview does not
      // cover is still not guessed. The same day the phone line got it too, on
      // the owner's word: the incoming agent by its id (isIntake). A probe with no
      // assistant id keeps found:false, as check_tools.py expects.
      if (channel(ctx) === "whatsapp" || isIntake(ctx)) {
        return {
          ok: true,
          found: true,
          topics: [{ title: OVERVIEW.title, facts: OVERVIEW.facts }],
          note: "No single service matched, so this is Homies in general. A question about what Homies is or " +
            "does is answered from it. Anything it does not cover you do not have: say so and offer the " +
            "office; do not guess.",
        };
      }
      return {
        ok: true,
        found: false,
        note: "No topic matched. Say you do not have that detail and offer the office; do not guess.",
      };
    }
    return {
      ok: true,
      found: true,
      topics: topics.map((t) => ({ title: t.title, facts: t.facts })),
    };
  },

  /**
   * The sender's own OXS payment link, for chat (17 Sep).
   *
   * OXS External API rev 1.3: GET /apartments/:id/payment-link on the finance
   * read-only key returns one link per active payer of the apartment and
   * notifies nobody. Whoever holds a link can see and pay that apartment's
   * balance and it never expires, so the identity here is the strongest thing
   * a chat has: the number the message came from, matched to residents.phone.
   * Nothing the resident TYPED is read -- unlike get_balance's name+phone gate,
   * which was built for reading a number aloud, not for handing over a key.
   * Owner decision. WhatsApp only: a phone call has nowhere to put a URL.
   *
   * The result is facts in the get_service_info style: `found` true with the
   * link, or `found` false with a reason and what to do, so the model always
   * has a route (the 15 Sep one: payment ticket + team note). Never an amount:
   * how much they owe is get_balance's question, behind its own gate.
   *
   * Store once, reuse: OXS mints a fresh link on every call and says to keep
   * the one you got, so a second ask returns the stored link with no call.
   * The response body is never logged -- a 200 body is a list of links.
   */
  async get_payment_link(args, ctx) {
    if (channel(ctx) !== "whatsapp") return { ok: false, error: "whatsapp only" };
    // E.164 from the envelope, never an argument. phoneOf() accepts Israeli
    // numbers only, so for an owner abroad (a +63 tester, a +1 landlord)
    // callerPhone is null; the call id carries the sender's number exactly as
    // WhatsApp gave it, and residents.phone holds foreign numbers the same way.
    const phone = reporterPhone(ctx);
    if (!phone) return { ok: false, error: "no sender number" };
    // The note is for the model, not for the resident: no sentence about WHY,
    // because a reason written out gets recited ("your number is not linked to
    // a flat"). `reason` is a code for the logs and the probe. The route is the
    // 15 Sep one, and a ticket needs an address, so the note says to ask for
    // it the way any ticket does -- a note that forbids asking leaves the model
    // nothing to do but claim.
    // 3 Dec (Yariv on #135; the owner: "the bot should always ask for the
    // address"): the payment ticket goes through the question every ticket
    // gets, whether to open it, naming the building and apartment to be
    // recorded even when the tenant already gave them, and opens only on the
    // yes. "If you do not yet have them, ask; then open" let #135, whose first
    // line gave the address, open with the building never named back. The
    // tool's description in the WhatsApp bot says the same
    // (n8n_whatsapp_intake.py, epoch 119).
    // 21 Dec (Homies: Yonatan on #258, "sharpen the difference between a payment request and opening a service
    // call"): it is a payment request, and said so. The bot asked "אני רוצה לפתוח קריאה כדי שנסדר את התשלום
    // בשבילך", Send cut the promise and left "אני רוצה לפתוח קריאה", and the flat it named (8, the house number)
    // was one the tenant never gave. The route itself is unchanged; the WhatsApp bot's texts say the same
    // (n8n_whatsapp_payreq.py, epoch 126).
    const ROUTE = "No link this time. Say nothing about why, and do not ask for a name or a " +
      "phone number. What they get instead is a payment request, not a service call: call it a " +
      "payment request (בקשת תשלום), never a ticket or a קריאה. Ask them in one short question " +
      "whether to record one, and name in that same question the building and apartment you will " +
      "record, even if they told you already; one they did not give you is asked for in it, never " +
      "filled in. Only on their yes, record it (open_request, type payment) and let the team know " +
      "(notify_team, reason payment). A payment request is recorded only once open_request has " +
      "returned its number.";
    const miss = (reason: string) => ({ ok: true, found: false, reason, note: ROUTE });

    // Refusals return before interactionId(): they write nothing.
    const { data: r } = await db.from("residents")
      .select("id,building,unit,oxs_ref").eq("phone", phone).maybeSingle();
    if (!r) return miss("number_not_on_file");

    // The flat that owes, when exactly one does. residents.unit is one flat of
    // possibly several (012), so it is not authoritative for an owner of two.
    const { data: ch } = await db.from("charges").select("unit")
      .eq("resident_id", r.id).eq("status", "unpaid");
    const units = [...new Set((ch ?? []).map((c: any) => String(c.unit ?? "").trim()).filter(Boolean))];
    if (units.length > 1) {
      return miss("several_apartments");
    }
    const unit = units[0] ?? String(r.unit ?? "").trim();

    // The resolution and the OXS call are oxsLinkFor()'s, shared with the debt
    // call since 20 Sep. `apartment`, not `unit`: the first simulation read
    // "unit" back as יחידה, which no resident says. The field name is the word
    // the model reaches for.
    const got = await oxsLinkFor(r, unit);
    if (!got.ok) return miss(got.reason);
    if (got.reused) return { ok: true, found: true, link: got.link, building: r.building, apartment: unit, reused: true };

    const iid = await interactionId(ctx);
    const { error } = await db.from("payment_links").insert({
      resident_id: r.id,
      interaction_id: iid,
      channel: "whatsapp",
      apartment_id: got.apartmentId,
      payer_id: got.payerId,
      link: got.link,
      status: "sent",
      note: args?.said ? String(args.said).slice(0, 500) : null,
    });
    // The link is minted and in hand; recording it is the lesser duty.
    if (error) console.error("payment link row failed", error.message);
    return { ok: true, found: true, link: got.link, building: r.building, apartment: unit };
  },

  /**
   * A photo the resident sent, copied out of Chatwoot and hung on their
   * ticket. Called by the WhatsApp workflow, never by the model: the model
   * cannot see images and has nothing to decide here.
   *
   * Links to the ticket this phone is currently working on, if there is one
   * (see linkableRequest); otherwise the row waits for the next open_request
   * from the same phone to adopt it. Deliberately does NOT mint an
   * interactions row: a photo is not a call.
   *
   * Never throws. A failed copy is one entry in `skipped` and the reply to the
   * resident is unaffected — the node that calls this continues on error.
   */
  async store_media(args, ctx) {
    const bare = barePhone(ctx);
    if (!bare) return { ok: false, error: "no phone" };
    // Chatwoot's ids are digits. The UChat copy's carry a "uchat:" prefix
    // (feature 21, 3 Nov): UChat numbers our messages from 1, Chatwoot's range,
    // so a bare UChat id would overwrite a Chatwoot photo with the same number
    // in the bucket. The prefix is kept on the row, where the dashboard matches
    // it to messages.external_id, and spelled "uchat-" in the file's name.
    const rawId = String(args?.message_id ?? "");
    const fromUchat = /^uchat:/i.test(rawId.trim());
    const digits = rawId.replace(/\D+/g, "");
    if (!digits) return { ok: false, error: "no message id" };
    const messageId = fromUchat ? "uchat:" + digits : digits;
    const fileId = fromUchat ? "uchat-" + digits : digits;

    const images = (Array.isArray(args?.attachments) ? args.attachments : [])
      .filter((a: any) => a && a.file_type === "image" && typeof a.data_url === "string")
      .slice(0, MEDIA_MAX_PER_MESSAGE);
    if (!images.length) return { ok: true, stored: 0, note: "no image attachments" };

    const target = await linkableRequest(ctx.callerPhone);
    const skipped: { i: number; reason: string }[] = [];
    let stored = 0;

    for (let i = 0; i < images.length; i++) {
      const url = String(images[i].data_url);
      if (!mediaAllowed(url)) { skipped.push({ i, reason: "host not allowed" }); continue; }
      try {
        const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000) });
        if (!res.ok) { skipped.push({ i, reason: `fetch ${res.status}` }); continue; }
        const mime = String(res.headers.get("content-type") ?? "").split(";")[0].trim();
        const ext = MEDIA_MIMES[mime];
        if (!ext) { skipped.push({ i, reason: `type ${mime || "unknown"}` }); continue; }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!bytes.length || bytes.length > MEDIA_MAX_BYTES) {
          skipped.push({ i, reason: `size ${bytes.length}` });
          continue;
        }
        const path = `${bare}/${fileId}-${i}.${ext}`;
        const { error: upErr } = await db.storage
          .from(MEDIA_BUCKET)
          .upload(path, bytes, { contentType: mime, upsert: true });
        if (upErr) { skipped.push({ i, reason: upErr.message }); continue; }
        const { error: rowErr } = await db
          .from("request_media")
          .upsert({
            request_id: target?.id ?? null,
            phone: bare,
            message_external_id: messageId,
            storage_path: path,
            mime,
            file_size: bytes.length,
          }, { onConflict: "storage_path", ignoreDuplicates: true });
        if (rowErr) { skipped.push({ i, reason: rowErr.message }); continue; }
        stored++;
      } catch (e) {
        skipped.push({ i, reason: String(e) });
      }
    }

    if (target && stored) {
      await recountImages(target.id);
      // The photo goes to the ticket's OXS call as a file (2 Dec, API rev 1.12).
      oxsNotesLater(target.id, ctx);
    }
    return { ok: true, stored, linked: target?.reference ?? null, skipped };
  },
};

// 14 Sep: the inbound voice agent's tool is `notify_team`. The name is a
// prompt -- "transfer" primed the model to step back and announce a
// hand-off; "notify" is what happens -- and the router above dispatches by
// name. Same handler, same row; the WhatsApp bot still calls it by the old
// name from its tool body.
tools.notify_team = tools.transfer_to_human;

// ---------------------------------------------------------------------------
// The end-of-call report
// ---------------------------------------------------------------------------
// Vapi POSTs this to the assistant's server URL once the call is over, carrying
// everything that only exists after the fact: the transcript, the recording, the
// reason it ended, the duration, the cost, and the per-stage latency.
//
// Nothing consumed it until 8 Aug, so `interactions` had zero rows while eleven
// test calls happened — every transcript, every latency number and every ended
// reason lived in the Vapi dashboard and nowhere the CRM, the scoreboard in
// 08-instrumentation or a native Hebrew reviewer could reach. The tools wrote
// stub interaction rows during the call and nothing ever filled them in.
//
// It also closes the hole `maxDurationSeconds` opens. Vapi hangs up on the
// second the cap expires, mid-word, and never tells the model it is coming — so
// the agent cannot be relied on to call save_partial_request first. A server
// that sees endedReason `max-duration-exceeded` writes the partial itself, from
// the transcript, with no cooperation from the model at all. That is the version
// that cannot be talked out of.

/** Vapi's endedReason -> what a human reading the CRM needs to know. */
function disposition(reason: string): string {
  if (!reason) return "unknown";
  if (reason.includes("assistant-said-end-call-phrase")) return "completed";
  if (reason.includes("customer-ended-call")) return "caller_hung_up";
  if (reason.includes("max-duration")) return "cut_off_time_limit";
  if (reason.includes("silence-timed-out")) return "silence";
  if (reason.includes("voicemail")) return "voicemail";
  if (reason.includes("error") || reason.includes("failed")) return `error:${reason}`;
  return reason;
}

// INTAKE_ASSISTANT_ID lives beside isIntake(), above the tools.

async function endOfCall(message: any, ctx: CallContext) {
  const call = message?.call ?? {};
  const artifact = message?.artifact ?? {};
  const endedReason = String(message?.endedReason ?? call?.endedReason ?? "");

  const startedAt = message?.startedAt ?? call?.startedAt ?? null;
  const endedAt = message?.endedAt ?? call?.endedAt ?? new Date().toISOString();
  const duration =
    message?.durationSeconds != null
      ? Math.round(Number(message.durationSeconds))
      : startedAt
      ? Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000)
      : null;

  // Vapi has moved this between message.performanceMetrics and the artifact
  // across versions, and reports it under two names. Read every known place: a
  // null here is indistinguishable from a fast call, which is the one number
  // this whole report was wired up to stop guessing at.
  const perf =
    message?.performanceMetrics ??
    artifact?.performanceMetrics ??
    call?.performanceMetrics ??
    {};
  const latency =
    perf?.turnLatency?.average ??
    perf?.modelLatencyAverage ??
    perf?.averageTurnLatency ??
    null;

  // The transcript, then the structured turns as a fallback. A call that ends in
  // the first second has neither, and an empty string is a truer record than a
  // null that reads as "we did not ask".
  const transcript =
    artifact?.transcript ??
    message?.transcript ??
    (Array.isArray(artifact?.messages)
      ? artifact.messages
          .filter((m: any) => m?.role && m?.role !== "system" && m?.message)
          .map((m: any) => `${m.role}: ${m.message}`)
          .join("\n")
      : null);

  const toolCalls = Array.isArray(artifact?.messages)
    ? artifact.messages
        .flatMap((m: any) => m?.toolCalls ?? [])
        .map((t: any) => ({ name: t?.function?.name, arguments: t?.function?.arguments }))
        .filter((t: any) => t.name)
    : [];

  const row = {
    channel: "voice",
    // Web calls have no phone number at either end. `type` is `webCall`,
    // `outboundPhoneCall` or `inboundPhoneCall`, and it is the only reliable
    // signal — the demo runs entirely on web calls, so direction cannot be
    // inferred from a customer number that is never there.
    // A web call has no direction of its own, so it takes the assistant's:
    // reaching the intake agent from a browser IS an inbound contact - someone
    // came to us - and since 2 Sep the dashboard's Calls page has a
    // talk-to-Michael widget doing exactly that, which was landing under
    // "outbound" with a null caller and confusing the list it appeared in.
    // A web call to any other assistant (the debt demo) stays outbound.
    // A dialer call reaches Vapi as inbound and is outbound by its name
    // (29 Oct); callDirection in route.ts holds all three rules.
    direction: callDirection(
      call?.customer ? call : { ...call, customer: message?.customer ?? {} },
      INTAKE_ASSISTANT_IDS),
    resident_id: ctx.residentId,
    caller_phone: callNumberOf(call),
    transcript,
    summary: message?.summary ?? artifact?.summary ?? null,
    audio_url: message?.recordingUrl ?? artifact?.recordingUrl ?? artifact?.recording?.stereoUrl ?? null,
    duration_seconds: duration,
    latency_ms: latency != null ? Math.round(Number(latency)) : null,
    tool_calls: toolCalls,
    started_at: startedAt,
    ended_at: endedAt,
  };

  // The tools create a stub row during the call, so update-then-insert rather
  // than insert. `disposition` is only written here if a tool has not already
  // set a more specific one — transfer:hardship says more than caller_hung_up,
  // and the transfer is the fact worth keeping.
  const existing = await db
    .from("interactions")
    .select("id, disposition, resident_id")
    .eq("external_call_id", ctx.callId)
    .maybeSingle();

  if (existing.data?.id) {
    await db
      .from("interactions")
      .update({
        ...row,
        resident_id: ctx.residentId ?? existing.data.resident_id,
        disposition: existing.data.disposition ?? disposition(endedReason),
      })
      .eq("id", existing.data.id);
    return { id: existing.data.id, endedReason, toolCalls, messages: artifact?.messages ?? [],
             disposition: existing.data.disposition ?? disposition(endedReason) };
  }

  const { data } = await db
    .from("interactions")
    .insert({ ...row, external_call_id: ctx.callId, disposition: disposition(endedReason) })
    .select("id")
    .single();
  return { id: data?.id ?? null, endedReason, toolCalls, messages: artifact?.messages ?? [],
           disposition: disposition(endedReason) };
}

/**
 * The promise with no tool behind it, repaired after the call (14 Sep).
 *
 * The prompt says the tool comes before the sentence; the model sometimes
 * says the sentence anyway (6 Sep: "I want a real person" got "someone from
 * the team will get back to you" and no call). Mid-call there is no hook --
 * conversation-update was left off on purpose -- so the report is where
 * this can be caught: every spoken line and every tool call are in it. When
 * the bot said the team knows and never called, the note is made now, from
 * the caller's own turns, source `backstop`. Late is truer than never.
 */
async function backstopTeamNote(
  interactionId: string | null, ctx: CallContext,
  toolCalls: Array<{ name?: string }>, messages: any[], dispo: string,
): Promise<boolean> {
  const called = toolCalls.some((t) => t?.name === "notify_team" || t?.name === "transfer_to_human");
  if (called || String(dispo ?? "").startsWith("transfer:")) return false;
  // Per spoken line, as the WhatsApp backstop judges per reply: joined, a
  // told-verb in turn two and a destination in turn five would match, and
  // one "shall I tell the team?" anywhere would excuse a later plain
  // "I told the team" (review, 14 Sep).
  const said_it = (Array.isArray(messages) ? messages : [])
    .filter((m: any) => (m?.role === "bot" || m?.role === "assistant") && m?.message)
    .some((m: any) => saidTeamKnows(String(m.message)));
  if (!said_it) return false;
  const said = (Array.isArray(messages) ? messages : [])
    .filter((m: any) => m?.role === "user" && m?.message)
    .map((m: any) => String(m.message).trim()).filter(Boolean).join(" / ").slice(0, 500);
  // The building and apartment, if the call wrote a ticket -- the note is
  // otherwise a call id nobody can ring back.
  let building = "", unit = "";
  if (interactionId) {
    const r = await db.from("requests").select("building, unit")
      .eq("interaction_id", interactionId).limit(1).maybeSingle();
    building = String(r.data?.building ?? "");
    unit = String(r.data?.unit ?? "");
  }
  return await voiceNote({
    call_id: ctx.callId,
    phone: ctx.callerPhone ?? "",
    building, unit,
    identifier: voiceIdentity(ctx.callId),
    label: await voiceLabel(building, unit),
    reason: "other", department: "",
    description: said || "שיחה קולית: הבוט אמר למתקשר שהצוות יודע, בלי לרשום מה",
    source: "backstop",
  });
}

/**
 * The same promise on a debt call, repaired after it (14 Dec).
 *
 * The Dialer's 11:13 UTC call that day: "אין לי כאן אפשרות לראות למה זה עוד מופיע עליך. אבל מישהו מהצוות
 * יחזור אליך לבדוק ולעדכן", no tool, and the tenant hung up. Nothing read a debt call for that sentence, so
 * nobody was told (Yariv: "איפה הבוט העביר את זה לצוות?"). Now the report is read for it as on the incoming
 * line, and the note goes to Collections in the tenant's WhatsApp chat (else the Voice inbox), with Michael's
 * words and the tenant's (debtPromise, debtPromiseText in teamnote.ts). Not after a hand-over, a ticket, a
 * standing order or a wrong party: those already have someone behind them, or nobody to call back.
 * `promised` says the sentence was found, whether or not n8n took the note.
 */
async function backstopDebtNote(
  ctx: CallContext, toolCalls: Array<{ name?: string; arguments?: unknown }>, messages: any[], dispo: string,
): Promise<{ promised: boolean; noted: boolean }> {
  const found = debtPromise(messages, toolCalls, dispo);
  if (!found) return { promised: false, noted: false };
  const who = await residentName(ctx.residentId);
  const building = String(ctx.building ?? "").trim();
  const units = [...new Set(ctx.charges.map((c) => String(c.unit ?? "").trim()).filter(Boolean))];
  const unit = String(ctx.unit ?? "").trim() || units.join(", ");
  const owed = Number(ctx.amount) || ctx.charges.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const noted = await voiceNote({
    call_id: ctx.callId,
    phone: ctx.callerPhone ?? "",
    building, unit,
    identifier: voiceIdentity(ctx.callId),
    label: await voiceLabel(building, unit),
    reason: "other",
    department: "collections",
    description: debtPromiseText({ who, promise: found.promise, said: found.said, owed }).slice(0, 500),
    source: "backstop",
    name: who ?? "",
  });
  return { promised: true, noted };
}

/**
 * The call was cut off by the duration cap and no row was written. Salvage one.
 *
 * Only fires when the call produced nothing — a completed request or a partial
 * the agent saved itself both count, and this stays out of the way. The
 * transcript goes in verbatim under `needs_review` because the alternative is
 * summarising it here, and a guessed building on a maintenance ticket sends
 * somebody to the wrong address.
 */
async function salvage(interactionId: string | null, ctx: CallContext, transcriptFrom: any) {
  if (!interactionId) return false;

  const already = await db
    .from("requests")
    .select("id")
    .eq("interaction_id", interactionId)
    .limit(1);
  if (already.data?.length) return false;

  const text = transcriptFrom ?? null;
  const { error } = await db.from("requests").insert({
    resident_id: ctx.residentId,
    interaction_id: interactionId,
    description: text ? String(text).slice(0, 4000) : null,
    building: ctx.building || null,
    unit: unitOf(ctx.unit),
    urgency: "normal",
    status: "needs_review",
    opened_via: channel(ctx),
    oxs_ref: "partial:cut_off",
  });
  return !error;
}

// ---------------------------------------------------------------------------
// Vapi's tool protocol
// ---------------------------------------------------------------------------
// It POSTs { message: { toolCalls: [ { id, function: { name, arguments } } ] } }
// and expects { results: [ { toolCallId, result } ] } where result is a string.
// `arguments` arrives as an object on some versions and a JSON string on others.

/**
 * Which agent answers a call on the 208 line (feature 18). Vapi sends
 * `assistant-request` because the address names no agent of its own.
 *
 * A dialer call to exactly one tenant on the debt call list gets the debt agent
 * with that tenant's figures, composed as the Call button composes them. Every
 * other call, and every doubt or error on the way, gets the incoming agent: the
 * answer every call on this line got before, and always an answer, because a
 * failed reply makes Vapi hang the caller up. Numbers are never logged.
 */
// The debt agent's live voice, for a call to a woman (route.ts, voiceForGender). Read
// from Vapi and kept ten minutes per worker, so most calls pay nothing for it; a
// failure is not kept, and it never throws: the call then keeps its own voice.
let debtVoice: { at: number; voice: Record<string, unknown> | null } | null = null;
async function liveDebtVoice(): Promise<Record<string, unknown> | null> {
  const key = Deno.env.get("VAPI_PRIVATE_KEY");
  if (!key) return null;
  if (debtVoice && Date.now() - debtVoice.at < 10 * 60_000) return debtVoice.voice;
  try {
    const res = await fetch(`https://api.vapi.ai/assistant/${DEBT_ASSISTANT_YARIV}`, {
      headers: { Authorization: `Bearer ${key}`, "User-Agent": "homies-debt-tools" },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      console.error("route: voice read", res.status);
      return null;
    }
    const voice = (await res.json())?.voice ?? null;
    debtVoice = { at: Date.now(), voice };
    return voice;
  } catch (e) {
    console.error("route: voice read failed", String(e));
    return null;
  }
}

/**
 * The keep-warm ping (supabase/040_keep_debt_tools_warm.sql): pg_cron posts
 * `keep-warm` every 15 s, pinned to Tokyo as Vapi's calls are, so a call's
 * `assistant-request` finds a worker already running. On 16 Nov the first call
 * after a quiet spell waited 2.4 s here, 1.7 s of it a worker starting, before
 * Vapi could answer the line; a warm worker routes it in about 0.15 s. A worker
 * on this plan lives about 75 s, so the ping comes well inside that.
 *
 * It does the cold parts once per worker: the connection to the database, and
 * the debt agent's voice for a woman's call. Never throws.
 */
async function keepWarm(): Promise<Record<string, unknown>> {
  const started = Date.now();
  const { error } = await db.from("residents").select("id").limit(1);
  const voice = await liveDebtVoice();
  return { ok: !error, warm: true, voice: Boolean(voice), ms: Date.now() - started };
}

// ---------------------------------------------------------------------------
// The dialer (feature 23, 25 Nov)
// ---------------------------------------------------------------------------
// The dashboard's /dialer puts the tenants a person chose in `dialer_calls`
// (migration 043). pg_cron posts `dialer-tick` here every 15 s while that queue
// has work, and a tick sends at most one tenant to Omni's dialer: only in
// calling hours, only when the bot's line is quiet, and only one lead at a
// time, because 208 takes one call and List 2 dials two leads per free agent.
// Every decision about WHO is the database's (dialer_claim_next, under one
// lock); this side reads the line, talks to Tokomni and writes down the answer.

/**
 * The bot's line, from Vapi's newest calls on 208: busy while one has not
 * ended, else quiet since the newest ended. An error says nothing about the
 * line, so the tick then neither gives up on a ringing lead nor sends one.
 */
async function dialerLine(): Promise<{ busy: boolean; quietSince: string | null; error?: string }> {
  const key = Deno.env.get("VAPI_PRIVATE_KEY");
  if (!key) return { busy: false, quietSince: null, error: "no VAPI_PRIVATE_KEY" };
  const line = Deno.env.get("VAPI_LINE_208_ID") ?? LINE_208;
  try {
    const res = await fetch(`https://api.vapi.ai/call?phoneNumberId=${line}&limit=5`, {
      headers: { Authorization: `Bearer ${key}`, "User-Agent": "homies-debt-tools" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { busy: false, quietSince: null, error: `vapi ${res.status}` };
    return lineOf(await res.json());
  } catch (e) {
    return { busy: false, quietSince: null, error: `vapi ${String(e).slice(0, 120)}` };
  }
}

async function dialerNote(error: string | null) {
  await db.from("dialer_state")
    .update({ last_tick_at: new Date().toISOString(), last_error: error })
    .eq("id", 1);
}

/**
 * A pause that ends by itself (16 Dec, migration 055; dialer.ts, pauseStep). Run before the calling-hours
 * check, so one due after closing time ends then, and the tick stops running for it. Omni's pause is
 * asked about with their own check (POST [], omniUp), never a lead. Says which pause it ended, or null.
 * Never throws: the pause stays, and the next tick tries again.
 */
async function dialerAutoResume(now: Date): Promise<string | null> {
  try {
    const { data: st, error } = await db.from("dialer_state")
      .select("paused_at,paused_why,resume_at").eq("id", 1).maybeSingle();
    if (error) throw new Error(error.message);
    const step = pauseStep(st, now, inCallingHours(now));
    if (step === "none") return null;
    const why = String(st?.paused_why ?? "");
    if (step === "later") {
      const at = nextCallingStart(now) ?? new Date(now.getTime() + OMNI_RECHECK_MS);
      await db.from("dialer_state").update({ resume_at: at.toISOString() }).eq("id", 1).eq("paused_why", why);
      return null;
    }
    if (step === "check") {
      const token = Deno.env.get("TOKOMNI_TOKEN")?.trim();
      let status = 0;
      if (token) {
        try {
          const res = await fetch(TOKOMNI_INSERT, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: "[]",
            signal: AbortSignal.timeout(OMNI_CHECK_WAIT_MS),
          });
          status = res.status;
          await res.text();
        } catch {
          status = 0;
        }
      }
      console.log("dialer: omni check", status, omniUp(status) ? "up" : "not yet");
      if (!omniUp(status)) {
        await db.from("dialer_state").update({ resume_at: new Date(now.getTime() + OMNI_RECHECK_MS).toISOString() })
          .eq("id", 1).eq("paused_why", why);
        return null;
      }
    }
    const { data: ended, error: e2 } = await db.rpc("dialer_auto_resume", { p_why: why });
    if (e2) throw new Error(e2.message);
    if (ended) console.log("dialer: the pause ended by itself", why);
    return ended ? why : null;
  } catch (e) {
    console.error("dialer: auto resume failed", String(e).slice(0, 200));
    return null;
  }
}

/** One tick. Never throws: what went wrong is written to dialer_state for the page. */
async function dialerTick(): Promise<Record<string, unknown>> {
  try {
    const now = new Date();
    const line = await dialerLine();
    const quiet = line.error || line.busy ? null : line.quietSince;
    const expired = await db.rpc("dialer_expire", { p_line_quiet_since: quiet });
    if (expired.error) throw new Error(`expire: ${expired.error.message}`);

    // 16 Dec (055): a pause whose time has come ends by itself. The next tick sends, so this one stays
    // short even after asking Omni.
    const resumed = await dialerAutoResume(now);
    if (resumed) {
      await dialerNote(null);
      return { ok: true, state: "resumed", why: resumed, expired: expired.data };
    }

    // Nothing a person pressed waits for the morning: they press again tomorrow. A next try
    // (migration 049, 9 Dec: Yariv's "כל שעתיים" when nobody answers) is held for the next calling
    // window first, so the cancel below never takes it; until then pg_cron does not tick for it.
    if (!inCallingHours(now)) {
      const until = nextCallingStart(now);
      const held = until ? await db.rpc("dialer_hold_redials", { p_until: until.toISOString() }) : null;
      if (held?.error) throw new Error(`hold: ${held.error.message}`);
      const { data } = await db.rpc("dialer_cancel_waiting", { p_why: "hours" });
      await dialerNote(null);
      return { ok: true, state: "closed", cancelled: data ?? 0, held: held?.data ?? 0, expired: expired.data };
    }
    // The next tries that are due join the queue (049), behind the same lock and checks as a press.
    const released = await db.rpc("dialer_release_due");
    if (released.error) throw new Error(`release: ${released.error.message}`);
    const token = Deno.env.get("TOKOMNI_TOKEN")?.trim();
    const campaign = Deno.env.get("TOKOMNI_CAMPAIGN_ID")?.trim();
    if (!token || !campaign) {
      const { data } = await db.rpc("dialer_cancel_waiting", { p_why: "not_connected" });
      await dialerNote("not_connected");
      return { ok: false, state: "not connected", cancelled: data ?? 0 };
    }
    if (line.error) {
      await dialerNote(line.error);
      return { ok: false, state: "line unknown", error: line.error };
    }
    if (line.busy) {
      await dialerNote(null);
      return { ok: true, state: "line busy", expired: expired.data };
    }

    const claim = await db.rpc("dialer_claim_next");
    if (claim.error) throw new Error(`claim: ${claim.error.message}`);
    const next = claim.data ?? {};
    if (next.state !== "send") {
      await dialerNote(null);
      return { ok: true, state: next.state, expired: expired.data };
    }

    // Feature 24: the tenant's flats read again from OXS, so the agent is told today's figure and
    // nobody who paid since the last sync is rung. If OXS does not answer, the last sync's stand.
    const fresh = await oxsRefreshPhone(String(next.phone ?? ""), false);
    if (fresh.ok && fresh.flats > 0) {
      const again = await db.rpc("press_call", { p_phone: String(next.phone ?? "") });
      if (!again.error && !again.data) {
        await db.from("dialer_calls").update({ status: "skipped", why: "paid", ended_at: new Date().toISOString() })
          .eq("id", next.id);
        await dialerNote(null);
        return { ok: true, state: "skipped", why: "paid" };
      }
      const amount = Number(again.data?.amount);
      if (!again.error && Number.isFinite(amount) && amount > 0) {
        await db.from("dialer_calls").update({ amount }).eq("id", next.id);
      }
    } else if (!fresh.ok) {
      console.warn("dialer: oxs refresh failed, sending on the last sync's figures", fresh.error);
    }

    const local = localOf(String(next.phone ?? ""));
    // Migration 052: a lead Tokomni answered with a server error is sent once more, with the same
    // external_id, which the claim hands back. A claim without the key (a database before 052) never
    // resends, so the lead cannot come back every 15 s.
    const known = Object.prototype.hasOwnProperty.call(next, "external_id");
    const kept = typeof next.external_id === "string" && next.external_id !== "" ? next.external_id : null;
    const resent = !known || kept !== null;
    const externalId = kept ?? externalIdFor(next.resident_id ?? null, now);
    if (!local) {
      await db.from("dialer_calls").update({ status: "failed", why: "number", ended_at: now.toISOString() })
        .eq("id", next.id);
      await dialerNote(null);
      return { ok: false, state: "bad number" };
    }
    let status = 0;
    let body = "";
    try {
      const res = await fetch(TOKOMNI_INSERT, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ external_id: externalId, campaign_id: campaign, number: local }),
        signal: AbortSignal.timeout(TOKOMNI_WAIT_MS),
      });
      status = res.status;
      body = await res.text();
    } catch (e) {
      body = String(e);
    }
    // ringing, failed, or (052) waiting a minute for its one resend; dialer.ts says which, and
    // whether the dialer pauses (Tokomni's or the token's refusal, not this lead's).
    const after = afterSend(status, body, externalId, resent, new Date());
    await db.from("dialer_calls").update(after.row).eq("id", next.id);
    // Numbers are never logged; the row id and the lead id say which press it was.
    console.log("dialer sent", String(next.id), externalId, status, after.state, resent ? "resent" : "first");
    if (after.pause) {
      // 055: Omni's own check is asked in 10 minutes, and the pause ends once it answers as it should.
      const at = Date.now();
      await db.from("dialer_state").update({
        paused_at: new Date(at).toISOString(), paused_why: "tokomni",
        resume_at: new Date(at + OMNI_RECHECK_MS).toISOString(),
      }).eq("id", 1);
    }
    await dialerNote(null);
    return { ok: true, state: after.state, tokomni: status };
  } catch (e) {
    console.error("dialer tick threw", String(e));
    try {
      await dialerNote(String(e).slice(0, 240));
    } catch {
      // the note is a courtesy; the next tick tries again
    }
    return { ok: false, error: String(e) };
  }
}

// ---------------------------------------------------------------------------
// OXS's own debt (feature 24, 25 Nov)
// ---------------------------------------------------------------------------
// The owner, on the Dialer page's amounts: "i need it to be accurate". charges were our estimate
// from payment records; now they are OXS's own figure. pg_cron posts `oxs-debts-sync` every 10
// minutes (migration 044). A run reads OXS's list of the flats that owe (GET /debts, one call),
// then the month-by-month detail of each flat whose totals changed, the flats being dialled first,
// and writes it through oxs_debt_apply. The dialer reads a tenant's flats again just before it
// rings them, and a number typed on the Dialer page is looked up the same way (oxsRefreshPhone).
// OXS is only read.

/** One read with OXS's finance key. Throws "oxs <status>"; a 429 stops the run that hit it. */
async function oxsDebtGet(path: string): Promise<any> {
  const key = Deno.env.get("OXS_KEY_DEBTS") ?? "";
  if (!key) throw new Error("no OXS_KEY_DEBTS");
  const res = await fetch(OXS_BASE + path, {
    headers: { "x-api-key": key, "user-agent": "homies-debt-tools/1.0" },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.status !== 1) {
    throw new Error(`oxs ${res.status}${body?.error ? ": " + String(body.error).slice(0, 80) : ""}`);
  }
  return body.data;
}

const oxsPause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Every row of a table, a thousand at a time (PostgREST's page). */
async function allRows(table: string, columns: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/**
 * The phones each owed flat's own OXS tenant list gives, for the flats whose GET /debts row gives none
 * (16 Dec, migration 054; scripts/oxs_flat_contacts.py fills it every hour). Never throws: a table that
 * cannot be read gives no phones, and the run goes on as it did before 054.
 */
async function flatContacts(): Promise<Map<string, Payer[]>> {
  try {
    const by = new Map<string, Array<Record<string, unknown>>>();
    for (const r of await allRows("oxs_flat_contacts", "apartment_ref,phone,name,role,rank")) {
      const ref = String(r?.apartment_ref ?? "");
      if (!ref) continue;
      if (!by.has(ref)) by.set(ref, []);
      by.get(ref)!.push(r);
    }
    return new Map([...by].map(([ref, rows]) => [ref, contactPayers(rows)]));
  } catch (e) {
    console.error("oxs debts: flat contacts not read", String((e as Error)?.message ?? e).slice(0, 160));
    return new Map();
  }
}

/**
 * One flat's items written into charges (044's oxs_debt_apply, 050's since 10 Dec). Throws on a database
 * error. The monthly payment goes on `phone`, the special payments on `special_phone` (specialPayer),
 * which is `phone` again when OXS lists no owner to take them.
 */
async function oxsApplyFlat(p: {
  ref: string; phone: string | null; name: string; building: string; unit: string; home: boolean;
  special_phone: string | null; special_name: string; special_home: boolean;
  fp: string | null; items: Item[]; overdue?: number; with_month?: number;
}): Promise<Record<string, any>> {
  const { data, error } = await db.rpc("oxs_debt_apply", { p });
  if (error) throw new Error(`apply: ${error.message}`);
  if (data?.error) throw new Error(`apply: ${data.error}`);
  return data ?? {};
}

/** What a phone owes now, from charges: every open month and special payment on its resident. */
async function owedOn(phone: string): Promise<number> {
  const { data, error } = await db.from("charges").select("amount,residents!inner(phone)")
    .eq("residents.phone", phone).eq("status", "unpaid").gt("amount", 0);
  if (error) throw new Error(`owed: ${error.message}`);
  return Math.round((data ?? []).reduce((s: number, c: any) => s + Number(c.amount || 0), 0) * 100) / 100;
}

/**
 * What a resident's flats still owe for this month, from the sync's latest GET /debts list
 * (openThisMonth, 29 Nov): the flat named by building and number when there is one, else the flats
 * whose debt is on the resident's phone. Reads only. A read that fails adds nothing, and is logged.
 */
async function openNow(residentId: string, unit: string | null, named: { address: string; unit: string } | null):
  Promise<Array<{ unit: string; period: string; amount: number }>> {
  try {
    const { data: last, error: e1 } = await db.from("oxs_debt_flats").select("seen_at")
      .order("seen_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    if (e1) throw new Error(e1.message);
    if (!last?.seen_at) return [];
    const cols = "number,phone,payers,overdue,with_month,seen_at";
    if (named) {
      const { data: flats, error } = await db.from("oxs_debt_flats").select(cols)
        .eq("address", named.address).eq("number", named.unit).limit(5);
      if (error) throw new Error(error.message);
      return openThisMonth(flats ?? [], null, String(last.seen_at), named.unit);
    }
    const { data: who } = await db.from("residents").select("phone").eq("id", residentId).maybeSingle();
    const phone = String(who?.phone ?? "");
    if (!phone) return [];
    const { data: flats, error: e2 } = await db.from("oxs_debt_flats").select(cols)
      .contains("phones", [phone]).limit(20);
    if (e2) throw new Error(e2.message);
    return openThisMonth(flats ?? [], phone, String(last.seen_at), unit);
  } catch (e) {
    console.error("balance: this month not read", String((e as Error)?.message ?? e).slice(0, 160));
    return [];
  }
}

/** One sync run. Never throws: how it went is written to oxs_debt_state for the page. */
async function oxsDebtsSync(): Promise<Record<string, unknown>> {
  const started = Date.now();
  const run = new Date().toISOString();
  const lease = await db.rpc("oxs_debt_lease", { p_seconds: 240 });
  if (lease.error) return { ok: false, error: `lease: ${lease.error.message}` };
  if (!lease.data) return { ok: true, state: "another run is going" };

  let owing: number | null = null;
  let overdueFlats: number | null = null;
  let pending: number | null = null;
  let clear = false;
  let error: string | null = null;
  let done = 0, failed = 0, mismatched = 0, written = 0, closed = 0, split = 0, gained = 0;
  try {
    const { data: st } = await db.from("oxs_debt_state").select("owing").eq("id", 1).maybeSingle();
    const listed = await oxsDebtGet("/debts");
    const rows: any[] = Array.isArray(listed?.results) ? listed.results : Array.isArray(listed) ? listed : [];
    owing = rows.length;
    if (!looksWhole(rows.length, st?.owing)) throw new Error(`oxs list too short: ${rows.length}`);

    const addresses = new Map<string, string>();
    for (const b of await allRows("buildings", "id,address")) {
      if (b?.id && b?.address) addresses.set(String(b.id), String(b.address));
    }
    // 16 Dec: a flat whose GET /debts row gives no phone takes the phones its own tenant list gives (054).
    const contacts = await flatContacts();
    const flats = rows.map((r) => flatOf(r, (id) => addresses.get(id))).filter((f): f is Flat => !!f)
      .map((f) => withContacts(f, contacts.get(f.ref)));
    overdueFlats = flats.filter((f) => f.overdue > 0).length;

    const seen = await db.rpc("oxs_debt_seen", { p_flats: flats, p_run: run });
    if (seen.error) throw new Error(`seen: ${seen.error.message}`);
    clear = true;
    const backlog: Array<{ ref: string; phone: string | null; legacy_phone: string | null }> =
      Array.isArray(seen.data) ? seen.data : [];
    pending = backlog.length;

    // The phone each flat is on: the one it is on now if OXS still lists it, else the one the old
    // estimate called, else the first payer (a renter's mobile first). Since 10 Dec that is the monthly
    // payment's phone; the special payments go to an owner's (specialPayer), and stay there once moved.
    const stored = new Map<string, { phone: string | null; special: string | null }>();
    for (const r of await allRows("oxs_debt_flats", "apartment_ref,phone,special_phone")) {
      stored.set(String(r.apartment_ref), { phone: r.phone ?? null, special: r.special_phone ?? null });
    }
    const legacy = new Map(backlog.map((b) => [b.ref, b.legacy_phone ?? null]));
    const partsOf = new Map(flats.map((f) => {
      const was = stored.get(f.ref);
      const monthly = choosePayer(f.payers, was?.phone, legacy.get(f.ref));
      return [f.ref, { monthly, special: specialPayer(f.payers, monthly, was?.special) }];
    }));
    // A phone's own flat counts the flats it holds special payments on, where it owes them.
    const home = homeFlats(flats, (f) => [
      partsOf.get(f.ref)?.monthly?.phone, f.special > 0 ? partsOf.get(f.ref)?.special?.phone : null,
    ]);
    const byRef = new Map(flats.map((f) => [f.ref, f]));
    // The split (10 Dec): a flat whose special payments are on another phone than specialPayer gives is
    // read again after the backlog, without waiting for its totals to change. The first runs after it
    // goes live move the ones on a renter's phone (159 flats on 10 Dec), a run's budget at a time.
    const queued = new Set(backlog.map((b) => b.ref));
    const moving = flats.filter((f) =>
      !queued.has(f.ref) && specialsMove(f, stored.get(f.ref), partsOf.get(f.ref)?.special?.phone));
    // 16 Dec: a flat written with no phone that has one now (gainsPhone) is read again too, after the backlog.
    const phoned = flats.filter((f) =>
      !queued.has(f.ref) && gainsPhone(f, stored.get(f.ref), partsOf.get(f.ref)?.monthly));
    const work = [
      ...backlog.map((b) => ({ ref: b.ref, why: "backlog" })),
      ...phoned.map((f) => ({ ref: f.ref, why: "gained" })),
      ...moving.map((f) => ({ ref: f.ref, why: "split" })),
    ];

    for (const b of work) {
      if (Date.now() - started > RUN_BUDGET_MS) break;
      const f = byRef.get(b.ref);
      if (!f) continue;
      await oxsPause(OXS_GAP_MS);
      try {
        const detail = await oxsDebtGet(`/apartments/${encodeURIComponent(f.ref)}/debts?lean=true`);
        const got = itemsOf(detail, new Date());
        // Checked on 35 real flats (25 Nov): every one added up. A flat that does not is still
        // written, as OXS gives it month by month; the count is in the run's log line.
        // Against the total with this month since 7 Dec: itemsOf writes this month too.
        if (!agrees(got, f.with_month)) mismatched++;
        const payer = partsOf.get(f.ref)?.monthly ?? null;
        const special = partsOf.get(f.ref)?.special ?? payer;
        const res = await oxsApplyFlat({
          ref: f.ref, phone: payer?.phone ?? null, name: payer?.name ?? "", building: f.address, unit: f.number,
          home: Boolean(payer && home.get(payer.phone) === f.ref),
          special_phone: special?.phone ?? null, special_name: special?.name ?? "",
          special_home: Boolean(special && home.get(special.phone) === f.ref),
          fp: f.fp, items: got.items, overdue: f.overdue, with_month: f.with_month,
        });
        written += Number(res.written ?? 0);
        closed += Number(res.closed ?? 0) + Number(res.legacy ?? 0);
        if (b.why === "split") {
          split++;
        } else if (b.why === "gained") {
          gained++;
        } else {
          done++;
          pending--;
        }
      } catch (e) {
        const why = String((e as Error)?.message ?? e);
        if (why.startsWith("oxs 429")) throw e;
        failed++;
        console.error("oxs debts: flat failed", f.ref, why.slice(0, 160));
      }
    }
  } catch (e) {
    error = String((e as Error)?.message ?? e).slice(0, 240);
    console.error("oxs debts sync", error);
  }
  let fin: any = null;
  try {
    const r = await db.rpc("oxs_debt_finish", {
      p_run: run, p_clear: clear, p_backlog: pending, p_owing: owing, p_overdue: overdueFlats, p_error: error,
    });
    fin = r.error ? { error: r.error.message } : r.data;
  } catch (e) {
    fin = { error: String(e).slice(0, 200) };
  }
  const out = {
    ok: !error, owing, overdue: overdueFlats, detailed: done, failed, mismatched, backlog: pending, split,
    gained, written, closed, finish: fin, ms: Date.now() - started, ...(error ? { error } : {}),
  };
  console.log("oxs debts sync", JSON.stringify(out));
  return out;
}

/**
 * A phone's flats read again from OXS, now: before the dialer rings it, and for a number typed on
 * the Dialer page. `typed` also finds a flat on which the number is any payer OXS lists, and puts
 * the flat's debt on it, since the person being called is the one the call is about. Never throws.
 * `flats` is how many were read; `owed` what the phone owes afterwards, from charges.
 *
 * Since 10 Dec (the split) a flat's monthly payment and its special payments can be on two phones. A
 * phone is refreshed for the flats it holds either on; each part stays where it is (specialPayer). A
 * typed number takes the monthly payment, and when it is an owner's the special payments come with it.
 */
async function oxsRefreshPhone(phone: string, typed: boolean): Promise<{
  ok: boolean; flats: number; owed: number; name?: string; error?: string;
}> {
  try {
    const cols = "apartment_ref,address,number,phone,special_phone,phones,payers,fingerprint";
    const q = db.from("oxs_debt_flats").select(cols);
    const { data: flats, error } = await (typed
      ? q.or(`phone.eq.${phone},special_phone.eq.${phone},phones.cs.{${phone}}`)
      : q.or(`phone.eq.${phone},special_phone.eq.${phone}`)).limit(6);
    if (error) throw new Error(`flats: ${error.message}`);
    let n = 0;
    let name: string | undefined;
    for (const f of flats ?? []) {
      if (n > 0) await oxsPause(OXS_GAP_MS);
      const detail = await oxsDebtGet(`/apartments/${encodeURIComponent(String(f.apartment_ref))}/debts?lean=true`);
      const got = itemsOf(detail, new Date());
      const payers: Payer[] = Array.isArray(f.payers) ? f.payers : [];
      const me = payers.find((p) => p?.phone === phone);
      if (!name && me?.name) name = String(me.name);
      const on = typed || !f.phone || f.phone === phone ? phone : String(f.phone);
      const monthly: Payer = payers.find((p) => p?.phone === on) ?? { phone: on, name: "", role: "renter" };
      const special = specialPayer(payers, monthly, f.special_phone ?? null) ?? monthly;
      await oxsApplyFlat({
        ref: String(f.apartment_ref), phone: monthly.phone, name: String(monthly.name ?? ""),
        building: String(f.address ?? ""), unit: String(f.number ?? ""), home: false,
        special_phone: special.phone, special_name: String(special.name ?? ""), special_home: false,
        fp: f.fingerprint ?? null, items: got.items,
      });
      n++;
    }
    return { ok: true, flats: n, owed: await owedOn(phone), ...(name ? { name } : {}) };
  } catch (e) {
    return { ok: false, flats: 0, owed: -1, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

/** The router saw a dialer call arrive on 208: if it is our lead, the tenant picked up. */
async function dialerAnswered(phone: string, callId: string): Promise<void> {
  try {
    const { error } = await db.rpc("dialer_answered", { p_phone: phone, p_call_id: callId });
    if (error) console.error("dialer answered", String(error.message ?? error));
  } catch (e) {
    console.error("dialer answered threw", String(e));
  }
}

async function assistantFor(message: any): Promise<Record<string, unknown>> {
  const intake = { assistantId: INTAKE_ASSISTANT_YARIV };
  try {
    const call = { ...(message?.call ?? {}) };
    if (!call.customer) call.customer = message?.customer ?? {};
    const phone = isDialerCall(call) ? callNumberOf(call) : null;
    // Feature 23: the dashboard's dialer learns its lead was answered. After the
    // answer to Vapi, so the tenant never waits on it.
    if (phone && call.id) background(dialerAnswered(phone, String(call.id)));
    // A woman's call needs the live voice. Asked now, beside the database rather
    // than after it, so a worker that has not kept it yet costs the longer of the
    // two, not both. A man's call never waits for it. Never throws.
    const voiceRead = phone ? liveDebtVoice() : Promise.resolve(null);
    let rows: unknown[] = [];
    if (phone) {
      const { data, error } = await db.from("v_debt_call_queue_person")
        .select("*").eq("phone", phone).limit(2);
      if (error) console.error("route: queue read failed", String(error.message ?? error));
      rows = data ?? [];
    }
    const route = routeOf(call, rows);
    console.log("route", String(call?.id ?? ""), route.agent, route.agent === "intake" ? route.why : "");
    if (route.agent !== "debt") return intake;
    const fixed = {
      callback_number: Deno.env.get("HOMIES_CALLBACK_NUMBER") ?? FIXED_DEFAULTS.callback_number,
      verification_email: Deno.env.get("HOMIES_VERIFICATION_EMAIL_SAY") ?? FIXED_DEFAULTS.verification_email,
      verification_email_spelled:
        Deno.env.get("HOMIES_VERIFICATION_EMAIL_SPELLED") ?? FIXED_DEFAULTS.verification_email_spelled,
      alt_payment: Deno.env.get("HOMIES_ALT_PAYMENT") ?? FIXED_DEFAULTS.alt_payment,
    };
    const variableValues = debtVariables(route.row, route.phone, fixed);
    const assistantOverrides: Record<string, unknown> = { variableValues };
    if (variableValues.gender === "f") {
      const voice = voiceForGender("f", await voiceRead,
        Deno.env.get("CARTESIA_DICT_FEMININE") ?? FEMININE_DICT);
      if (voice) assistantOverrides.voice = voice;
      console.log("route voice", voice ? "feminine dictionary" : "kept (no voice read)");
    }
    return { assistantId: DEBT_ASSISTANT_YARIV, assistantOverrides };
  } catch (e) {
    console.error("route threw; the incoming agent answers", String(e));
    return intake;
  }
}

Deno.serve(async (req) => {
  // Feature 26: the one path that answers a Chatwoot login instead of the tool secret (doclink.ts says who).
  if (isDocLinkPath(req.url)) {
    try {
      return await docLink(req, Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    } catch (e) {
      console.error("doc-link threw", String(e));
      return new Response(JSON.stringify({ ok: false, error: "failed" }), {
        status: 500, headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
      });
    }
  }
  if (req.headers.get("x-homies-secret") !== SECRET || !SECRET) {
    return new Response(JSON.stringify({ error: "unauthorised" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "bad json" }), { status: 400 });
  }

  const message = body?.message ?? {};
  const ctx = context(message);
  const calls = message?.toolCalls ?? [];

  // Server messages arrive on the same URL as tool calls and are told apart by
  // `type`. Everything that is not a tool call gets 200 and is ignored by name:
  // Vapi retries a non-2xx, and a status-update retried forever is noise that
  // looks like an outage. Adding a serverMessage to the assistant is therefore
  // safe here — an unhandled one costs nothing.
  const type = String(message?.type ?? "");
  if (type && !calls.length) {
    if (type === "assistant-request") {
      return new Response(JSON.stringify(await assistantFor(message)), {
        headers: { "content-type": "application/json" },
      });
    }
    if (type === "keep-warm") {
      return new Response(JSON.stringify(await keepWarm()), {
        headers: { "content-type": "application/json" },
      });
    }
    if (type === "dialer-tick") {
      return new Response(JSON.stringify(await dialerTick()), {
        headers: { "content-type": "application/json" },
      });
    }
    // Feature 24. "wait": true runs the pass inside the request and answers with its result. pg_cron
    // sends it since 7 Dec (migration 047): a pass left to run after the answer was cut off at about
    // 85-90 s with a backlog, before oxs_debt_finish. Without "wait" the pass still runs in the background.
    if (type === "oxs-debts-sync") {
      if (message?.wait === true) {
        return new Response(JSON.stringify(await oxsDebtsSync()), {
          headers: { "content-type": "application/json" },
        });
      }
      background(oxsDebtsSync());
      return new Response(JSON.stringify({ ok: true, state: "started" }), {
        headers: { "content-type": "application/json" },
      });
    }
    // A number typed on the Dialer page: its flats from OXS now, before it is queued.
    if (type === "oxs-debts-phone") {
      const phone = String(message?.phone ?? "").trim();
      const out = /^\+972[0-9]{8,9}$/.test(phone)
        ? await oxsRefreshPhone(phone, true)
        : { ok: false, flats: 0, owed: -1, error: "number" };
      return new Response(JSON.stringify(out), { headers: { "content-type": "application/json" } });
    }
    // Feature 27: "Message" on the dashboard's Tenants page. Which Chatwoot page to open for this tenant; a
    // number Chatwoot does not know becomes a contact. Nothing is sent to the tenant (chatopen.ts).
    if (type === "chat-open") {
      const out = await chatOpen(fetch, Deno.env.get("CHATWOOT_API_TOKEN") ?? "", message?.phone, {
        name: message?.name, building: message?.building, unit: message?.unit,
      });
      const last4 = String(message?.phone ?? "").replace(/\D+/g, "").slice(-4);
      console.log("chat-open", last4, out.ok ? `${out.kind}${out.created ? " created" : ""}` : `${out.error} ${out.status ?? ""}`);
      return new Response(JSON.stringify(out), { headers: { "content-type": "application/json" } });
    }
    if (type !== "end-of-call-report") {
      return new Response(JSON.stringify({ ok: true, ignored: type }), {
        headers: { "content-type": "application/json" },
      });
    }
    try {
      const { id, endedReason, toolCalls, messages, disposition: dispo } = await endOfCall(message, ctx);
      let salvaged = false;
      if (endedReason.includes("max-duration") || endedReason.includes("silence-timed-out")) {
        const artifact = message?.artifact ?? {};
        salvaged = await salvage(id, ctx, artifact?.transcript ?? message?.transcript ?? null);
      }
      let backstopped = false;
      if (isIntake(ctx)) {
        try {
          backstopped = await backstopTeamNote(id, ctx, toolCalls, messages, dispo);
        } catch (e) {
          console.error("backstop threw", ctx.callId, String(e));
        }
      }
      // Feature 23: a dialer call ended, so the dashboard's lead is done and the
      // line is free for the next tenant. Only a lead we sent matches.
      const ended = message?.call?.customer ? message.call : { ...(message?.call ?? {}), customer: message?.customer ?? {} };
      if (isDialerCall(ended)) {
        try {
          const { error } = await db.rpc("dialer_ended", {
            p_call_id: String(ctx.callId ?? ""), p_phone: callNumberOf(ended), p_interaction: id,
          });
          if (error) console.error("dialer ended", ctx.callId, String(error.message ?? error));
        } catch (e) {
          console.error("dialer ended threw", ctx.callId, String(e));
        }
      }
      // 14 Dec: the debt agent's promise is read too, AFTER the line is freed above: finding the tenant's
      // WhatsApp chat and posting the note can take seconds when Chatwoot is slow, and the next tenant's call
      // must not wait on it. `promised` says the sentence was found (the sandbox's guard refuses n8n, so there
      // `backstopped` is false either way).
      let promised: boolean | undefined;
      if (isDebtAgent(ctx)) {
        try {
          const b = await backstopDebtNote(ctx, toolCalls, messages, dispo);
          promised = b.promised;
          backstopped = b.noted;
        } catch (e) {
          console.error("debt backstop threw", ctx.callId, String(e));
        }
      }
      return new Response(JSON.stringify({ ok: true, interaction: id, salvaged, backstopped,
                                            ...(promised === undefined ? {} : { promised }) }), {
        headers: { "content-type": "application/json" },
      });
    } catch (e) {
      // 200 on failure, on purpose. The call is already over, so a retry storm
      // buys nothing, and the report is the only copy — losing it to a 500 that
      // Vapi replays six times is worse than losing it once, visibly.
      return new Response(JSON.stringify({ ok: false, error: String(e) }), {
        headers: { "content-type": "application/json" },
      });
    }
  }

  const results = await Promise.all(
    calls.map(async (c: any) => {
      const name = c?.function?.name;
      let args = c?.function?.arguments ?? {};
      if (typeof args === "string") {
        try { args = JSON.parse(args); } catch { args = {}; }
      }

      const fn = tools[name];
      if (!fn) return { toolCallId: c.id, result: JSON.stringify({ ok: false, error: `unknown tool ${name}` }) };

      try {
        return { toolCallId: c.id, result: JSON.stringify(await fn(args, ctx)) };
      } catch (e) {
        // Never throw at Vapi. A 500 mid-call is dead air; a failed result at
        // least lets the agent say it will check and come back to them.
        return { toolCallId: c.id, result: JSON.stringify({ ok: false, error: String(e) }) };
      }
    }),
  );

  return new Response(JSON.stringify({ results }), {
    headers: { "content-type": "application/json" },
  });
});
