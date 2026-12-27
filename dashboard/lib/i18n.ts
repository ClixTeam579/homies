import { cookies } from 'next/headers';

/**
 * Two languages, one dashboard.
 *
 * The staff who read this are Hebrew speakers and the data in it — building
 * names, descriptions, resident names — has always been Hebrew. Only the chrome
 * was English, so every page was already mixed script with the layout running
 * the wrong way. Hebrew is therefore the default; English stays because the
 * people building it read English, and a bug report is easier to write in the
 * language the code is in.
 *
 * WHY A COOKIE AND NOT A URL PARAM. Everything else on this dashboard puts its
 * state in the URL on purpose — a filtered view should be a link you can send a
 * colleague. Language is the exception: it belongs to the reader, not to the
 * view. Carrying `?lang=` on every link would double the size of every href
 * builder on every page, and sending somebody a filtered list of tickets would
 * also silently change their interface language.
 */
export type Locale = 'he' | 'en';

export const LOCALES: Locale[] = ['he', 'en'];
export const COOKIE = 'homies_lang';

export function getLocale(): Locale {
  const v = cookies().get(COOKIE)?.value;
  return v === 'en' ? 'en' : 'he';
}

export const dir = (l: Locale) => (l === 'he' ? 'rtl' : 'ltr');

/**
 * Theme, read the same way language is: a cookie, on the server, before a byte
 * of HTML is written.
 *
 * The design system's default is dark and this follows it, so `undefined` means
 * dark. Doing it server-side rather than with a script in the head is what
 * stops the flash — there is no moment where the page is one theme and then
 * becomes the other, because the `data-theme` attribute is already in the
 * markup that arrives. The cost is that the choice cannot follow the operating
 * system automatically; the system's own contract is an explicit dark default
 * plus a switch, so that is what this is.
 */
export type Theme = 'dark' | 'light';
export const THEME_COOKIE = 'homies_theme';

export function getTheme(): Theme {
  return cookies().get(THEME_COOKIE)?.value === 'light' ? 'light' : 'dark';
}

/** Locale-aware dates. Hebrew staff read day-first; the ISO slice did not. */
export function when(iso: string | null | undefined, l: Locale) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(l === 'he' ? 'he-IL' : 'en-GB', {
    timeZone: 'Asia/Jerusalem',
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(d);
}

type Entry = { he: string; en: string };

/**
 * Flat keys, not nested. A nested tree reads better in the file and worse at
 * the call site, where `t('debts.cards.inReview')` and a typo in the middle
 * segment fail the same silent way. Flat keys are one lookup and TypeScript
 * catches an unknown one.
 */
const S = {
  // --- chrome -------------------------------------------------------------
  'app.name':          { he: 'הומיז',            en: 'Homies' },
  'app.subtitle':      { he: 'ניהול בניינים',    en: 'Building management' },
  'nav.overview':      { he: 'סקירה',            en: 'Overview' },
  'nav.tickets':       { he: 'קריאות',           en: 'Tickets' },
  'nav.debts':         { he: 'חובות',            en: 'Debts' },
  'nav.conversations': { he: 'שיחות ווטסאפ',     en: 'Conversations' },
  'nav.chats':         { he: 'צ׳אטים',           en: 'Chats' },
  'nav.calls':         { he: 'שיחות טלפון',      en: 'Calls' },
  'nav.voice':         { he: 'שיחת סוכן קולי',  en: 'Voice Agent call' },
  'nav.dialer':        { he: 'חייגן',            en: 'Dialer' },
  'nav.tenants':       { he: 'דיירים',           en: 'Tenants' },
  'nav.sync':          { he: 'ייבוא',            en: 'Import' },
  'nav.settings':      { he: 'הגדרות',           en: 'Settings' },
  'nav.signOut':       { he: 'יציאה',            en: 'Sign out' },
  'nav.menu':          { he: 'תפריט',            en: 'Menu' },
  'nav.tabs':          { he: 'ניווט ראשי',       en: 'Main navigation' },
  // The sidebar has 200px for a label and the tab bar has 78. "Conversations"
  // and "שיחות ווטסאפ" both run off the end of a tab, and a truncated label is
  // worse than a short one — it looks like a broken layout rather than a name.
  // These are the names the same destinations go by when there is no room.
  'tab.overview':      { he: 'סקירה',            en: 'Overview' },
  'tab.dialer':        { he: 'חייגן',            en: 'Dialer' },
  'tab.tickets':       { he: 'קריאות',           en: 'Tickets' },
  'tab.debts':         { he: 'חובות',            en: 'Debts' },
  'tab.conversations': { he: 'ווטסאפ',           en: 'Chats' },
  'tab.chats':         { he: 'צ׳אטים',           en: 'Chats' },
  'tab.calls':         { he: 'טלפון',            en: 'Calls' },
  'tab.tenants':       { he: 'דיירים',           en: 'Tenants' },
  'tab.voice':         { he: 'סוכן קולי',        en: 'Voice' },
  'lang.switch':       { he: 'English',          en: 'עברית' },
  'lang.switchLabel':  { he: 'Switch to English', en: 'החלף לעברית' },

  // --- topbar and rail chrome ---------------------------------------------
  // The design system groups its sidebar under uppercase micro-labels. Hebrew
  // has no case, so "MAIN MENU" cannot be shouted the way English can — the
  // uppercase transform simply does nothing to Hebrew letters. The label still
  // earns its place as a grouping line at the same size and tracking; it just
  // reads as small muted text rather than as small muted capitals, which is
  // what Hebrew typography does in that position anyway.
  'nav.group.main':    { he: 'תפריט ראשי',      en: 'Main menu' },
  'nav.group.support': { he: 'מערכת',           en: 'System' },
  'chrome.greeting':   { he: 'שלום',            en: 'Welcome' },
  'chrome.greetingSub':{ he: 'זה מה שקורה היום בבניינים', en: "Here's what is happening across the buildings" },
  'chrome.search':     { he: 'חיפוש בכל המערכת', en: 'Search everything' },
  'chrome.settings':   { he: 'הגדרות',          en: 'Settings' },
  'chrome.staff':      { he: 'צוות',            en: 'Staff' },
  'theme.dark':        { he: 'כהה',             en: 'Dark' },
  'theme.light':       { he: 'בהיר',            en: 'Light' },
  'theme.switchLabel': { he: 'מעבר לתצוגה בהירה או כהה', en: 'Switch between light and dark' },
  'load.loading':      { he: 'טוען…',           en: 'Loading…' },
  'overview.seeAll':   { he: 'לכל הקריאות',     en: 'See all' },

  // --- overview charts ----------------------------------------------------
  'chart.activity':    { he: 'פעילות השבוע',      en: 'This week' },
  'chart.tickets':     { he: 'קריאות שנפתחו',     en: 'Tickets opened' },
  'chart.calls':       { he: 'שיחות של הסוכן',    en: 'Agent calls' },
  'chart.links':       { he: 'לינקים לתשלום',     en: 'Payment links' },
  // 16 Sep, the client's review ("the dashboard shows zero tasks"): the
  // third slice is closed tickets now, not the payment links nobody sends.
  // requests has no resolved-at column, so the window is by opening date.
  'chart.resolved':    { he: 'קריאות שנסגרו',     en: 'Tickets resolved' },
  'chart.resolvedNote':{ he: 'לפי תאריך הפתיחה: קריאות שנפתחו בטווח וכבר נסגרו.',
                         en: 'By opening date: tickets opened in the range that are now resolved.' },
  'chart.events':      { he: 'פעולות',            en: 'events' },
  'chart.perDay':      { he: 'קריאות שנפתחו, לפי יום', en: 'Tickets opened, by day' },
  'chart.vsPrev':      { he: 'מול התקופה הקודמת', en: 'vs the period before' },
  'chart.noneInRange': { he: 'אין נתונים בטווח הזה.', en: 'Nothing in this range.' },
  'range.d7':          { he: '7 ימים',           en: '7 days' },
  'range.d30':         { he: '30 יום',           en: '30 days' },
  'range.d90':         { he: '90 יום',           en: '90 days' },
  'range.from':        { he: 'מתאריך',           en: 'From' },
  'range.to':          { he: 'עד תאריך',         en: 'To' },
  'range.apply':       { he: 'הצג',              en: 'Apply' },
  'range.custom':      { he: 'טווח תאריכים',     en: 'Date range' },
  'chart.nothingYet':  { he: 'טרם נשלח',          en: 'none yet' },
  'chart.noActivity':  { he: 'לא נרשמה פעילות בשבוע האחרון.', en: 'No activity in the last seven days.' },
  // Said once, under the chart, because a zero segment with no explanation
  // reads as a broken chart rather than as a feature that is not wired up.
  'chart.linksNote':   { he: 'הסוכן יודע ליצור לינק לתשלום, אבל עדיין אין מי שישלח אותו — לכן המספר אפס.',
                         en: 'The agent can raise a payment link, but nothing delivers it yet — which is why that number is zero.' },

  // --- shared column headings --------------------------------------------
  'col.reference':  { he: 'מספר קריאה', en: 'Reference' },
  'col.what':       { he: 'מה',          en: 'What' },
  'col.where':      { he: 'איפה',        en: 'Where' },
  'col.caller':     { he: 'טלפון הפונה', en: 'Caller' },
  'col.type':       { he: 'סוג',         en: 'Type' },
  'col.urgency':    { he: 'דחיפות',      en: 'Urgency' },
  'col.status':     { he: 'סטטוס',       en: 'Status' },
  'col.via':        { he: 'הגיע דרך',    en: 'Via' },
  'col.opened':     { he: 'נפתחה',       en: 'Opened' },
  'col.when':       { he: 'מתי',         en: 'When' },
  'col.resident':   { he: 'דייר',        en: 'Resident' },
  'col.phone':      { he: 'טלפון',       en: 'Phone' },
  'col.building':   { he: 'בניין',       en: 'Building' },
  'col.unit':       { he: 'דירה',        en: 'Unit' },
  'col.amount':     { he: 'סכום',        en: 'Amount' },
  'col.period':     { he: 'תקופה',       en: 'Period' },
  'col.summary':    { he: 'תקציר',       en: 'Summary' },
  'col.outcome':    { he: 'תוצאה',       en: 'Outcome' },
  'col.length':     { he: 'אורך',        en: 'Length' },
  'col.latency':    { he: 'זמן תגובה',   en: 'Latency' },
  'col.direction':  { he: 'כיוון',       en: 'Direction' },
  'col.number':     { he: 'מספר',        en: 'Number' },
  'col.attempt':    { he: 'ניסיון',      en: 'Attempt' },

  // --- statuses, shown as words not codes ---------------------------------
  'status.open':        { he: 'פתוחה',    en: 'Open' },
  'status.in_progress': { he: 'בטיפול',   en: 'In progress' },
  'status.resolved':    { he: 'נסגרה',    en: 'Resolved' },
  'status.cancelled':   { he: 'בוטלה',    en: 'Cancelled' },
  'status.needs_review':{ he: 'לבדיקה',   en: 'Needs review' },
  'status.all':         { he: 'הכול',     en: 'All' },

  // --- every other code shown as a word (16 Sep, the client's review) ---
  // The tickets and calls tables printed `opened_via`, `direction`,
  // `disposition` and `type` as the database spells them. Staff read Hebrew.
  'via.oxs':            { he: 'OXS',       en: 'OXS' },
  'via.voice':          { he: 'טלפון',     en: 'Phone' },
  'via.whatsapp':       { he: 'ווטסאפ',    en: 'WhatsApp' },
  'via.staff':          { he: 'צוות',      en: 'Staff' },
  'direction.inbound':  { he: 'נכנסת',     en: 'Inbound' },
  'direction.outbound': { he: 'יוצאת',     en: 'Outbound' },
  // The same words fill_category_he() writes (migrations 015, 031), for the
  // rows that predate the trigger or carry no label.
  'type.plumbing':      { he: 'אינסטלציה', en: 'Plumbing' },
  'type.electrical':    { he: 'חשמל',      en: 'Electrical' },
  'type.lighting':      { he: 'תאורה',     en: 'Lighting' },
  'type.elevator':      { he: 'מעלית',     en: 'Elevator' },
  'type.cleaning':      { he: 'ניקיון',    en: 'Cleaning' },
  'type.gardening':     { he: 'גינון',     en: 'Gardening' },
  'type.pest_control':  { he: 'הדברה',     en: 'Pest control' },
  'type.locksmith':     { he: 'מנעולן',    en: 'Locksmith' },
  'type.fire_safety':   { he: 'כיבוי אש',  en: 'Fire safety' },
  'type.maintenance':   { he: 'אחזקה',     en: 'Maintenance' },
  'type.other':         { he: 'אחר',       en: 'Other' },
  'type.complaint':     { he: 'תלונה',     en: 'Complaint' },
  'type.payment':       { he: 'תשלום',     en: 'Payment' },
  // How a call ended. `transfer:<reason>` and `error:<code>` carry a prefix.
  'disp.completed':     { he: 'הסתיימה',      en: 'Completed' },
  'disp.caller_hung_up':{ he: 'המתקשר ניתק',  en: 'Caller hung up' },
  'disp.silence':       { he: 'שקט על הקו',   en: 'Silence' },
  'disp.transfer':      { he: 'נמסר לצוות',   en: 'Passed to the team' },
  'disp.error':         { he: 'תקלה טכנית',   en: 'Technical error' },
  'reason.caller_request': { he: 'ביקש בן אדם',  en: 'asked for a person' },
  'reason.hardship':       { he: 'קושי כלכלי',   en: 'hardship' },
  'reason.payment':        { he: 'תשלום',        en: 'payment' },
  'reason.emergency':      { he: 'חירום',        en: 'emergency' },
  'reason.contract':       { he: 'חוזה',         en: 'contract' },
  'reason.other':          { he: 'אחר',          en: 'other' },
  'reason.language':       { he: 'שפה',          en: 'language' },
  'reason.distress':       { he: 'מצוקה',        en: 'distress' },
  'reason.dispute':        { he: 'מחלוקת',       en: 'dispute' },
  'reason.not_understood': { he: 'לא הובן',      en: 'not understood' },
  'reason.billing':        { he: 'חיוב',         en: 'billing' },
  'reason.move':           { he: 'כניסה או יציאה מדירה', en: 'moving' },
  'reason.quote':          { he: 'הצעת מחיר',    en: 'quote' },
  'reason.ownership':      { he: 'בעלות',        en: 'ownership' },
  'reason.bank_transfer':  { he: 'העברה בנקאית', en: 'bank transfer' },   // 19 Nov: both phone agents and WhatsApp

  'urgency.low':       { he: 'נמוכה',   en: 'Low' },
  'urgency.normal':    { he: 'רגילה',   en: 'Normal' },
  'urgency.high':      { he: 'גבוהה',   en: 'High' },
  'urgency.emergency': { he: 'חירום',   en: 'Emergency' },

  // --- overview -----------------------------------------------------------
  'overview.title':      { he: 'סקירה',                en: 'Overview' },
  'overview.openTickets':{ he: 'קריאות פתוחות',        en: 'Open tickets' },
  'overview.urgent':     { he: 'דחופות ופתוחות',       en: 'Urgent, open' },
  'overview.allTickets': { he: 'קריאות, מאז ומתמיד',   en: 'Tickets, all time' },
  'overview.resolved':   { he: 'קריאות שנסגרו, מאז ומתמיד', en: 'Resolved, all time' },
  'overview.convos':     { he: 'שיחות ווטסאפ',         en: 'Conversations' },
  'overview.calls':      { he: 'שיחות טלפון שתועדו',   en: 'Calls recorded' },
  'overview.last7':      { he: 'שבעת הימים האחרונים',  en: 'Last 7 days' },
  'overview.empty':      { he: 'שום דבר בשבעת הימים האחרונים.', en: 'Nothing in the last 7 days.' },

  // --- tickets ------------------------------------------------------------
  'tickets.title':      { he: 'קריאות',   en: 'Tickets' },
  'tickets.save':       { he: 'שמירה',    en: 'Save' },
  'tickets.empty':      { he: 'אין קריאות.', en: 'No tickets.' },
  'tickets.emptyStatus':{ he: 'אין קריאות בסטטוס {status}.', en: 'No tickets with status {status}.' },
  'tickets.unit':       { he: 'קריאות',   en: 'tickets' },
  // Not "gone" any more — a departure is a closure and the sync writes it as
  // one. This fires only on a ticket still open our side that OXS is not
  // serving, which means the importer could not reconcile that row.
  // Fires only when the LAST IMPORT looked and did not find it — not on a
  // clock. No {ago}: the age belongs to the importer, not to the ticket,
  // and /sync is where importer lag is reported.
  'tickets.notInOxs':   { he: 'לא נמצאה ב-OXS בייבוא האחרון', en: 'not found in OXS at the last import' },
  'tickets.lastSeen':   { he: 'נראתה לאחרונה ב-OXS ב-{when}', en: 'Last seen in OXS {when}' },
  'tickets.earlier':    { he: '+{n} קודמות', en: '+{n} earlier' },
  'tickets.photo':      { he: 'תמונה מהדייר', en: 'Photo from the resident' },

  // --- debts --------------------------------------------------------------
  'debts.title':        { he: 'יתרות פתוחות',   en: 'Open balances' },
  'debts.byApartment':  { he: 'לפי דירה',       en: 'By apartment' },
  'debts.byOwner':      { he: 'לפי בעלים',      en: 'By owner' },
  'debts.headApartment':{ he: 'לפי דירה, מהגבוה לנמוך',  en: 'By apartment, largest first' },
  'debts.headOwner':    { he: 'לפי דייר, מהגבוה לנמוך',  en: 'By resident, largest first' },
  'debts.totalOpen':    { he: 'סך הפתוח',       en: 'Total open' },
  'debts.openIn':       { he: 'פתוח ב-{month}', en: 'Open in {month}' },
  'debts.apartments':   { he: 'דירות שחייבות',  en: 'Apartments owing' },
  'debts.residents':    { he: 'דיירים שחייבים', en: 'Residents owing' },
  'debts.inReview':     { he: 'בבדיקה',         en: 'In review' },
  'debts.monthsOwed':   { he: 'חודשים שחייבים', en: 'Months owed' },
  'debts.owed':         { he: 'חוב',            en: 'Owed' },
  'debts.owedIn':       { he: 'חוב ({month})',  en: 'Owed ({month})' },
  'debts.colApartment': { he: 'דירה',           en: 'Apartment' },
  'debts.colApartments':{ he: 'דירות',          en: 'Apartments' },
  'debts.call':         { he: 'חיוג',           en: 'Call' },
  'debts.callBtn':      { he: 'חייג',           en: 'Call' },
  'debts.pin':          { he: 'קוד',            en: 'PIN' },
  'debts.noNumber':     { he: 'אין עדיין מספר', en: 'no number yet' },
  'debts.alsoApt':      { he: 'וגם דירה {units} · {total} בסך הכול', en: 'also apt {units} · {total} total' },
  'debts.emptyAll':     { he: 'אף אחד לא חייב כלום.', en: 'Nobody owes anything.' },
  'debts.emptyMonth':   { he: 'אף אחד לא חייב עבור {month}.', en: 'Nobody owes for {month}.' },
  'debts.calling':      { he: 'מחייג ל-{phone} עכשיו, שיחה {id}. היא תופיע תחת שיחות טלפון כשתסתיים.',
                          en: 'Calling {phone} now — call {id}. It will appear under Calls when it ends.' },
  'debts.notCalled':    { he: 'לא חייג ל-{phone}: {why}', en: 'Did not call {phone}: {why}' },
  'debts.unitAp':       { he: 'דירות',  en: 'apartments' },
  'debts.unitRes':      { he: 'דיירים', en: 'residents' },
  'debts.disputed':     { he: 'במחלוקת', en: 'disputed' },
  'debts.pending':      { he: 'ממתין',   en: 'pending' },

  // --- conversations ------------------------------------------------------
  'convos.title':   { he: 'שיחות ווטסאפ',    en: 'Conversations' },
  'convos.who':     { he: 'מי',              en: 'Who' },
  'convos.last':    { he: 'הודעה אחרונה',    en: 'Last message' },
  'convos.count':   { he: 'הודעות',          en: 'Messages' },
  'convos.lang':    { he: 'שפה',             en: 'Lang' },
  'convos.human':   { he: 'נציג נכנס',       en: 'Human' },
  'convos.activity':{ he: 'פעילות אחרונה',   en: 'Last activity' },
  'convos.yes':     { he: 'כן',              en: 'yes' },
  'convos.botOnly': { he: 'בוט בלבד',        en: 'bot only' },
  'convos.empty':   { he: 'אין עדיין שיחות.', en: 'No conversations yet.' },
  'convos.unit':    { he: 'שיחות',           en: 'conversations' },

  // --- calls --------------------------------------------------------------
  'calls.title':     { he: 'שיחות טלפון',   en: 'Calls' },
  'calls.all':       { he: 'כל השיחות',     en: 'All calls' },
  'calls.noAnswer':  { he: 'ללא מענה',      en: 'No answer' },
  'calls.links':     { he: 'לינקים שנשלחו', en: 'Links sent' },
  'calls.search':    { he: 'חיפוש במה שנאמר, עברית או אנגלית', en: 'Search what was said - Hebrew or English' },
  'calls.searchBtn': { he: 'חיפוש',         en: 'Search' },
  'calls.clear':     { he: 'ניקוי',         en: 'clear' },
  'voice.title':          { he: 'שיחת סוכן קולי', en: 'Voice Agent call' },
  'voice.tabIntake':      { he: 'קליטת פניות (מיכאל)', en: 'Inbound intake' },
  'voice.tabDebt':        { he: 'מעקב חובות', en: 'Debt follow-up' },
  'voice.who':            { he: 'למי מתקשרים', en: 'Who is being called' },
  'voice.source':         { he: 'נתוני אמת', en: 'Live data' },
  'voice.idle':           { he: 'מוכן', en: 'Idle' },
  'voice.connecting':     { he: 'מתחבר...', en: 'Connecting…' },
  'voice.live':           { he: 'בשיחה', en: 'Live' },
  'voice.start':          { he: 'התחלת שיחה', en: 'Start call' },
  'voice.hangup':         { he: 'ניתוק', en: 'Hang up' },
  'voice.mute':           { he: 'השתקת מיקרופון', en: 'Mute' },
  'voice.unmute':         { he: 'ביטול השתקה', en: 'Unmute' },
  'voice.agent':          { he: 'מיכאל', en: 'Michael' },
  'voice.you':            { he: 'אתם', en: 'You' },
  'voice.failed':         { he: 'השיחה לא הצליחה להתחיל. בדקו שהמיקרופון מאושר לדפדפן.',
                            en: 'The call could not start. Check the browser has microphone permission.' },
  'voice.micHint':        { he: 'שיחת אינטרנט מהדפדפן — המיקרופון נדרש.',
                            en: 'A web call from this browser — microphone required.' },
  'voice.transcriptHint': { he: 'התחילו שיחה ודברו, או כתבו למטה — השיחה תופיע כאן.',
                            en: 'Start a call and talk, or type below — the conversation appears here.' },
  'voice.told':           { he: 'מה הסוכן מקבל לפני השיחה', en: 'What the agent is told before it dials' },
  'voice.sample':         { he: 'נתוני דוגמה', en: 'Example data' },
  'voice.chatPlaceholder': { he: 'אפשר גם לכתוב לסוכן כאן…', en: 'Type a message to the agent…' },
  'voice.send':           { he: 'שליחה', en: 'Send' },
  'voice.chatFailed':     { he: 'ההודעה לא נשלחה. נסו שוב.', en: 'The message did not go through. Try again.' },
  'voice.card':           { he: 'כרטיס {n}', en: 'card {n}' },
  'voice.noCard':         { he: 'אין כרטיס', en: 'no card' },
  'voice.empty':          { he: 'אין כרגע חובות פתוחים להתקשר עליהם.', en: 'No open debts to call about right now.' },
  'voice.notConfigured':  { he: 'העמוד כבוי: חסרים משתני הסביבה של Vapi.', en: 'Switched off: the Vapi env values are not set.' },
  'calls.view':      { he: 'צפייה בשיחה',   en: 'View call' },
  'calls.unknown':   { he: 'לא ידוע',       en: 'unknown' },
  'calls.noSummary': { he: 'אין תקציר',     en: 'no summary' },
  'calls.emptyNoAnswer': { he: 'אף אחד עוד לא נשאר ללא מענה.', en: 'Nobody has gone unanswered yet.' },
  'calls.emptyLinks':    { he: 'עוד לא נשלחו לינקים לתשלום.',  en: 'No payment links sent yet.' },
  'calls.newer':     { he: 'חדשות יותר',    en: 'Newer' },
  'calls.older':     { he: 'ישנות יותר',    en: 'Older' },
  'calls.unit':      { he: 'שורות',         en: 'rows' },
  'calls.inbound':   { he: 'נכנסות',        en: 'Inbound' },
  'calls.outbound':  { he: 'יוצאות',        en: 'Outbound' },
  'calls.emptySearch':     { he: 'שום דבר שנאמר בשיחה לא תואם ל"{q}".',
                             en: 'Nothing said in a call matches “{q}”.' },
  'calls.emptySearchHint': { he: 'רק שיחות עם תמלול יכולות להתאים, ולישנות ביותר אין.',
                             en: 'Only calls with a transcript can match, and the oldest calls have none.' },
  'calls.emptyNone':       { he: 'לא תועדו עדיין שיחות.', en: 'No calls recorded yet.' },
  'calls.emptyDirection':  { he: 'לא תועדו עדיין שיחות {direction}.',
                             en: 'No {direction} calls recorded yet.' },
  'calls.emptyHint':       { he: 'דוחות סוף שיחה חוברו ב-8 באוגוסט; שורות מופיעות כאן מהשיחה הבאה שתתבצע.',
                             en: 'End-of-call reports were wired on 8 Aug; rows appear here from the next call placed.' },
  'calls.linksNote':       { he: '"נשלח" אומר ש-OXS אישרה שהלינק יצא. אם הוא שולם נראה רק ב-OXS, אז שום דבר כאן לא נחשב כסף שהתקבל.',
                             en: '“sent” means OXS confirmed the link went out — whether it was paid is only visible in OXS, so nothing here counts as money received.' },

  // --- sync ---------------------------------------------------------------
  'sync.title':      { he: 'ייבוא מ-OXS',        en: 'Import from OXS' },
  'sync.lastReal':   { he: 'הייבוא האמיתי האחרון', en: 'Last real import' },
  'sync.residents':  { he: 'דיירים מ-OXS',       en: 'Residents from OXS' },
  'sync.arrears':    { he: 'חובות מ-OXS',        en: 'Arrears from OXS' },
  'sync.requests':   { he: 'קריאות מ-OXS',       en: 'Requests from OXS' },
  'sync.runNow':     { he: 'הרצה עכשיו',         en: 'Run it now' },
  'sync.runBtn':     { he: 'הרץ ייבוא עכשיו',    en: 'Run import now' },
  'sync.running':    { he: 'ריצה כבר מתבצעת',    en: 'A run is already going' },
  'sync.recent':     { he: 'ריצות אחרונות',      en: 'Recent runs' },
  'sync.startedBy':  { he: 'הופעל על ידי',       en: 'Started by' },
  'sync.result':     { he: 'תוצאה',              en: 'Result' },
  'sync.took':       { he: 'משך',                en: 'Took' },
  'sync.openLog':    { he: 'פתח יומן',           en: 'Open log' },
  'sync.seeWhy':     { he: 'ראה למה',            en: 'see why' },
  'sync.never':      { he: 'מעולם',              en: 'never' },
  'sync.empty':      { he: 'לא תועדו ריצות.',    en: 'No runs recorded yet.' },
  'sync.blurb':      { he: 'דיירים, חובות וקריאות שירות, פעמיים ביום בחצות וב-15:00 שעון ישראל. OXS היא לקריאה בלבד: שום דבר כאן לא כותב אליה בחזרה.',
                       en: 'Residents, arrears and maintenance requests, twice a day at midnight and 3pm Israel time. OXS is read-only: nothing here ever writes back to it.' },
  'sync.runningNow': { he: 'רצה עכשיו',        en: 'running now' },
  'sync.tookLabel':  { he: 'לקח {d}',          en: 'took {d}' },
  'sync.newestAdded':{ he: 'החדש ביותר נוסף {ago}', en: 'newest added {ago}' },
  'sync.refreshed':  { he: 'רועננה לאחרונה {ago}',  en: 'last refreshed {ago}' },
  'sync.noneImported': { he: 'אף ריצה בהיסטוריה הזאת לא ייבאה כלום.',
                         en: 'No run in this history imported anything.' },
  'sync.noneWhy':    { he: 'כל ריצה למטה או דולגה כחצי הלא נכון של זוג שעון קיץ, או התחילה ולא סיימה. השורות למעלה הגיעו מריצות קודמות. בדוק את שורות "החדש ביותר" כדי לראות לפני כמה זמן.',
                       en: 'Every run listed below either skipped as the wrong half of a daylight-saving pair, or started and did not finish. The rows above arrived from earlier runs — check the newest-row lines to see how long ago.' },
  'sync.openLast':   { he: 'פתח את היומן האחרון', en: 'open the last log' },
  'sync.lastEnded':  { he: 'הריצה האחרונה הסתיימה ב-{how}.', en: 'The last run ended {how}.' },
  'sync.nothingSince': { he: 'שום דבר לא נכנס מאז {ago}.', en: 'Nothing has come in since {ago}.' },
  'sync.nothingFrom':  { he: 'שום דבר לא נכנס ממנה.',     en: 'Nothing has come in from it.' },
  'sync.dryRun':     { he: 'ריצה יבשה, מושכת ומדווחת, לא כותבת כלום',
                       en: 'Dry run — fetch and report, write nothing' },
  'sync.notWiredT':  { he: 'הכפתור עוד לא חובר.', en: 'Button not wired yet.' },
  'sync.notWired':   { he: 'הפעלת ריצה דורשת טוקן של גיטהאב עם הרשאה להתחיל תהליכים, שמוחזק על ידי האפליקציה ולא על ידי אדם. הוסיפו טוקן מצומצם למאגר הזה עם Actions: read and write, בשם GITHUB_DISPATCH_TOKEN בפרויקט בוורסל. כל מה שלמעלה עובד בלעדיו.',
                       en: 'Triggering a run needs a GitHub token with permission to start workflows, held by this app rather than by a person. Add a fine-grained token scoped to this repository with Actions: read and write, as GITHUB_DISPATCH_TOKEN in the Vercel project. Everything above works without it.' },
  'sync.bySchedule': { he: 'לפי לוח זמנים',   en: 'schedule' },
  'sync.byHand':     { he: 'ידנית',            en: 'by hand' },
  'sync.footnote':   { he: 'הייבוא רץ פעמיים ביום. הקרון של גיטהאב עובד לפי UTC ואין בו שעון קיץ, אז כל ריצה מתוזמנת פעמיים — לשני ההיסטים האפשריים של ישראל — וזו שלא בשעה הנכונה נעצרת תוך שניות. הריצות האלו לא מופיעות כאן, והן גם לא כישלון.',
                       en: 'The import runs twice a day. GitHub schedules on UTC and has no daylight saving, so each run is scheduled twice — once for each possible Israel offset — and the wrong-hour twin quits in seconds. Those are not listed here, and they are not failures.' },
  'sync.stateRunning':{ he: 'רצה',               en: 'running' },
  'sync.hidden':     { he: '{n} ריצות כאלו הוסתרו מהרשימה.', en: '{n} such exits hidden from this list.' },
  'sync.stateDone':  { he: 'יובא',               en: 'imported' },

  'thread.noMessages': { he: 'אין הודעות.',      en: 'No messages.' },
  'thread.recent':     { he: 'קריאות אחרונות',  en: 'Recent tickets' },
  'thread.resident':   { he: 'דייר',            en: 'Resident' },
  'thread.agent':      { he: 'נציג',            en: 'Agent' },
  'thread.bot':        { he: 'מיכאל',           en: 'Michael' },
  'call.title':        { he: 'שיחה',            en: 'Call' },
  'call.back':         { he: 'כל השיחות',       en: 'All calls' },
  'call.conversation': { he: 'השיחה',           en: 'Conversation' },
  'call.noTranscript': { he: 'אין תמלול לשיחה הזאת.', en: 'No transcript on this call.' },
  'call.summary':      { he: 'תקציר',           en: 'Summary' },
  'call.recording':    { he: 'הקלטה',           en: 'Recording' },
  'call.recordingGone': { he: 'ההקלטה כבר לא זמינה: Vapi שומרת הקלטות לזמן מוגבל.',
                          en: 'The recording is no longer available: Vapi keeps recordings for a limited time.' },
  'call.recordingDown': { he: 'לא הצלחנו להביא את ההקלטה כרגע. אפשר לרענן את הדף.',
                          en: 'Could not fetch the recording just now. Refresh the page to try again.' },
  'call.details':      { he: 'פרטים',           en: 'Details' },
  'call.tools':        { he: 'כלים שהופעלו',    en: 'Tools called' },
  'call.turns':        { he: 'תורות',           en: 'Turns' },

  // --- pager --------------------------------------------------------------
  'pager.rows':  { he: 'שורות',                 en: 'rows' },
  'pager.of':    { he: 'עמוד {page} מתוך {pages} · {total} {unit}',
                   en: 'page {page} of {pages} · {total} {unit}' },
  'pager.prev':  { he: 'הקודם',                 en: 'Previous' },
  'pager.next':  { he: 'הבא',                   en: 'Next' },

  // --- login --------------------------------------------------------------
  'login.title':    { he: 'כניסה',       en: 'Sign in' },
  'login.email':    { he: 'אימייל',      en: 'Email' },
  'login.password': { he: 'סיסמה',       en: 'Password' },
  'login.submit':   { he: 'כניסה',       en: 'Sign in' },
  'login.working':  { he: 'רגע…',        en: 'Signing in…' },

  // --- search -------------------------------------------------------------
  'search.title':    { he: 'חיפוש',              en: 'Search' },
  'search.blurb':    { he: 'קריאות, דיירים, הודעות ושיחות — בחיפוש אחד.',
                       en: 'Tickets, residents, messages and calls, in one search.' },
  'search.go':       { he: 'חפש',                en: 'Search' },
  'search.prompt':   { he: 'מה מחפשים?',          en: 'What are you looking for?' },
  'search.promptHint':{ he: 'שם של דייר, מספר טלפון, מספר קריאה, או משפט שנאמר בוואטסאפ או בשיחה.',
                       en: 'A resident, a phone number, a ticket reference, or something that was said in a message or a call.' },
  'search.short':    { he: 'עוד תו אחד לפחות — אות בודדת מחזירה כמעט הכל.',
                       en: 'One more character — a single letter matches almost everything.' },
  'search.none':     { he: 'לא נמצא כלום עבור “{q}”.', en: 'Nothing found for “{q}”.' },
  'search.noneHint': { he: 'שווה לנסות רק את שם המשפחה, או את ארבע הספרות האחרונות של הטלפון.',
                       en: 'Try just the surname, or the last four digits of the phone number.' },
  'search.tickets':  { he: 'קריאות',             en: 'Tickets' },
  'search.debt':       { he: 'חוב לפי חודש', en: 'Debt by month' },
  'search.residents':{ he: 'דיירים',             en: 'Residents' },
  'search.messages': { he: 'הודעות ווטסאפ',      en: 'WhatsApp messages' },
  'search.calls':    { he: 'שיחות טלפון',        en: 'Calls' },
  'search.said':     { he: 'מה נכתב',            en: 'Message' },
  'search.openResident': { he: 'לדייר',          en: 'Open' },
  'search.openThread':   { he: 'לשיחה',          en: 'Thread' },
  // Said rather than left implied: a list that stops at eight looks like a list
  // of eight, and somebody acts on "there are only two of these" being wrong.
  'search.showing':  { he: 'מוצגות {shown} מתוך {total} — הישנות יותר לא כאן.',
                       en: 'Showing {shown} of {total} — the older ones are not here.' },

  // --- tenants (feature 27, 9 Dec) ----------------------------------------
  // "Message" opens the tenant's WhatsApp chat in Chatwoot; nothing is sent from the dashboard.
  'tenants.title':      { he: 'דיירים', en: 'Tenants' },
  'tenants.blurb':      { he: 'מחפשים דייר לפי שם, טלפון, בניין או דירה ולוחצים "שלח הודעה": הצ׳אט שלו בוואטסאפ נפתח ב-Chatwoot.',
                          en: 'Find a tenant by name, phone, building or flat and press "Message": their WhatsApp chat opens in Chatwoot.' },
  'tenants.placeholder':{ he: 'שם, טלפון, בניין או דירה', en: 'Name, phone, building or flat' },
  'tenants.go':         { he: 'חפש', en: 'Search' },
  'tenants.prompt':     { he: 'את מי מחפשים?', en: 'Who are you looking for?' },
  'tenants.promptHint': { he: 'שם משפחה, מספר טלפון, או שם הבניין ומספר הדירה.',
                          en: 'A surname, a phone number, or the building and the flat number.' },
  'tenants.short':      { he: 'עוד תו אחד לפחות — אות בודדת מחזירה כמעט את כולם.',
                          en: 'One more character — a single letter matches almost everyone.' },
  'tenants.none':       { he: 'אין דייר שמתאים ל-“{q}”.', en: 'No tenant matches “{q}”.' },
  'tenants.noneHint':   { he: 'שווה לנסות רק את שם המשפחה, או את ארבע הספרות האחרונות של הטלפון.',
                          en: 'Try just the surname, or the last four digits of the phone number.' },
  'tenants.found':      { he: 'נמצאו: {n}', en: 'Found: {n}' },
  'tenants.more':       { he: 'מוצגים {shown} הראשונים. כדי לצמצם, אפשר להוסיף בניין, דירה או שם.',
                          en: 'Showing the first {shown}. Add a building, a flat or a name to narrow it.' },
  'tenants.message':    { he: 'שלח הודעה', en: 'Message' },
  'tenants.messageName':{ he: 'פתיחת הצ׳אט של {name} ב-Chatwoot', en: "Open {name}'s chat in Chatwoot" },
  'tenants.landline':   { he: 'קווי, בלי וואטסאפ', en: 'Landline, no WhatsApp' },
  // The person's role in OXS (residents.payer_role, OXS's payerType), 10 Dec.
  'tenants.role':       { he: 'שוכר או בעלים', en: 'Renter or owner' },
  'tenants.role.renter':{ he: 'שוכר', en: 'Renter' },
  'tenants.role.owner': { he: 'בעלים', en: 'Owner' },
  'tenants.role.manager':{ he: 'מנהל נכס', en: 'Property manager' },
  'tenants.how':        { he: 'הצ׳אט נפתח בלשונית חדשה ב-Chatwoot, ושם כותבים את ההודעה. לדייר שעוד אין לו צ׳אט נפתח דף איש הקשר, ומשם שולחים לו הודעה חדשה ובוחרים תבנית. אם עברו יותר מ-24 שעות מההודעה האחרונה של הדייר, וואטסאפ מאפשר לפתוח שיחה רק בתבנית. דייר שעוד לא קיים ב-Chatwoot נוסף לשם עם השם שלו ב-OXS. מהדף הזה עצמו לא נשלח כלום.',
                          en: "The chat opens in a new tab in Chatwoot, where you write the message. A tenant with no chat yet opens on their contact page, where you start a new message and pick a template. More than 24 hours after the tenant's last message, WhatsApp lets a conversation start only with a template. A tenant Chatwoot does not have yet is added with their OXS name. Nothing is sent from this page itself." },
  'tenants.err.notfound':{ he: 'לא מצאנו את הדייר או את מספר הטלפון שלו. כדאי לחפש שוב ולנסות שוב.',
                          en: 'Could not find that tenant or their phone number. Search again and retry.' },
  'tenants.err.number': { he: 'מספר הטלפון של הדייר ב-OXS לא תקין, אז אי אפשר לפתוח לו צ׳אט.',
                          en: "The tenant's phone number in OXS is not valid, so no chat can be opened." },
  'tenants.err.chatwoot':{ he: 'לא הצלחנו לפתוח את הצ׳אט ב-Chatwoot ({why}). אפשר לנסות שוב.',
                          en: 'Could not open the chat in Chatwoot ({why}). Try again.' },
  'tenants.err.setup':  { he: 'הכפתור עוד לא מחובר למערכת.', en: 'The button is not connected to the system yet.' },

  // --- settings -----------------------------------------------------------
  'settings.title':     { he: 'הגדרות',            en: 'Settings' },
  'settings.blurb':     { he: 'הפרטים שלך, והדרך שבה המערכת נראית לך.',
                          en: 'Your account, and how this dashboard looks to you.' },

  'settings.profile':   { he: 'הפרופיל שלי',       en: 'Profile' },
  'settings.photo':     { he: 'תמונה',              en: 'Photo' },
  'settings.photoChoose':{ he: 'בחירת תמונה',       en: 'Choose a photo' },
  'settings.photoChange':{ he: 'החלפת תמונה',       en: 'Change photo' },
  'settings.photoRemove':{ he: 'הסרת התמונה',       en: 'Remove photo' },
  'settings.photoSave': { he: 'שמירת התמונה',       en: 'Save photo' },
  'settings.photoSaving':{ he: 'מעלה…',             en: 'Uploading…' },
  'settings.photoHint': { he: 'התמונה נחתכת לריבוע ומוקטנת ל־256 פיקסלים בדפדפן, לפני שהיא נשלחת.',
                          en: 'Cropped square and shrunk to 256px in your browser, before it is sent.' },
  'settings.photoSaved':{ he: 'התמונה עודכנה.',     en: 'Photo updated.' },
  'settings.name':      { he: 'שם לתצוגה',          en: 'Display name' },
  'settings.nameHint':  { he: 'מה שיופיע בסרגל הצד ובפינה. אם משאירים ריק, נשתמש בכתובת המייל.',
                          en: 'What shows in the sidebar and the corner. Leave it empty and we use your email address.' },
  'settings.nameSave':  { he: 'שמירה',              en: 'Save' },
  'settings.nameSaved': { he: 'השם עודכן.',         en: 'Name updated.' },
  'settings.errImage':  { he: 'זה לא קובץ תמונה.',  en: 'That is not an image file.' },
  'settings.errBig':    { he: 'הקובץ גדול מדי.',    en: 'That file is too large.' },
  'settings.errRead':   { he: 'לא הצלחנו לפתוח את התמונה הזאת.',
                          en: 'That image could not be opened.' },
  'settings.errUpload': { he: 'ההעלאה נכשלה. נסו שוב בעוד רגע.',
                          en: 'The upload did not go through. Try again in a moment.' },
  'settings.account':   { he: 'החשבון שלי',        en: 'Account' },
  'settings.email':     { he: 'אימייל',            en: 'Email address' },
  // Said plainly because it is true and because the alternative is a "Role:
  // Admin" line that means nothing. There is one policy, `staff_read`, and it
  // grants every signed-in account the same read of every table.
  'settings.accessAll': { he: 'לכל מי שמחובר יש בדיוק אותה גישה — צפייה בכל הבניינים. אין עדיין הפרדה לפי תפקיד.',
                          en: 'Everyone signed in has the same access: read everything, across every building. There are no roles yet.' },
  'settings.lastSignIn':{ he: 'כניסה אחרונה',      en: 'Last signed in' },
  'settings.created':   { he: 'החשבון נפתח',       en: 'Account opened' },
  'settings.whoAdds':   { he: 'חשבונות נפתחים ידנית על ידי מנהל המערכת. אין הרשמה עצמית לדשבורד.',
                          en: 'Accounts are opened by hand by an administrator. Nobody can sign themselves up.' },

  'settings.password':  { he: 'שינוי סיסמה',       en: 'Password' },
  'settings.currentPw': { he: 'הסיסמה הנוכחית',    en: 'Current password' },
  'settings.newPw':     { he: 'סיסמה חדשה',        en: 'New password' },
  'settings.againPw':   { he: 'הסיסמה החדשה שוב',  en: 'New password again' },
  'settings.pwRule':    { he: 'לפחות 8 תווים.',    en: 'At least 8 characters.' },
  'settings.pwSave':    { he: 'עדכון הסיסמה',      en: 'Update password' },
  'settings.pwSaved':   { he: 'הסיסמה עודכנה.',    en: 'Password updated.' },
  'settings.errWrong':  { he: 'הסיסמה הנוכחית לא נכונה.',
                          en: 'That is not the current password.' },
  'settings.errMismatch':{ he: 'שתי הסיסמאות החדשות לא זהות.',
                          en: 'The two new passwords are not the same.' },
  'settings.errShort':  { he: 'הסיסמה החדשה קצרה מ־8 תווים.',
                          en: 'The new password is shorter than 8 characters.' },
  'settings.errSame':   { he: 'הסיסמה החדשה זהה לנוכחית.',
                          en: 'The new password is the same as the current one.' },
  'settings.errFailed': { he: 'העדכון לא עבר. נסו שוב בעוד רגע.',
                          en: 'The update did not go through. Try again in a moment.' },

  'settings.appearance':{ he: 'תצוגה',             en: 'Appearance' },
  'settings.theme':     { he: 'ערכת צבעים',        en: 'Theme' },
  'settings.language':  { he: 'שפה',               en: 'Language' },
  'settings.remembered':{ he: 'הבחירה נשמרת בדפדפן הזה בלבד.',
                          en: 'Remembered in this browser only.' },

  'settings.session':   { he: 'החיבור',            en: 'Session' },
  'settings.signOutNote':{ he: 'יציאה מהחשבון בדפדפן הזה. לא משפיע על מכשירים אחרים.',
                          en: 'Signs you out in this browser. Other devices stay signed in.' },

  // --- dialer test (feature 20) ---------------------------------------------
  'dialer.title':       { he: 'בדיקת חייגן', en: 'Dialer test' },
  'dialer.blurb':       { he: 'מספר שמזינים כאן נכנס ל-List 2 בטוקומני, והחייגן מתקשר אליו מיד. בלי להכין ולהעלות קובץ אקסל.',
                          en: 'A number entered here goes into List 2 in Tokomni, and the dialer rings it straight away. No Excel file to make and upload.' },
  'dialer.numberHead':  { he: 'חיוג למספר', en: 'Ring a number' },
  'dialer.number':      { he: 'מספר טלפון', en: 'Phone number' },
  'dialer.ring':        { he: 'חייג', en: 'Ring' },
  'dialer.ringName':    { he: 'חייג ל{name}', en: 'Ring {name}' },
  'dialer.sending':     { he: 'שולח…', en: 'Sending…' },
  'dialer.numberHint':  { he: 'מספר ישראלי, עם מקפים או בלי, גם עם 972 בהתחלה. מי שברשימת החייבים לחיוג יקבל את סוכן מעקב החובות, וכל מספר אחר את מיכאל, סוכן קליטת הפניות.',
                          en: 'An Israeli number, with or without dashes, with or without 972 in front. Someone on the debt call list gets the debt agent; any other number gets Michael, the intake agent.' },
  'dialer.listRules':   { he: 'החייגן מתקשר רק כש-List 2 פועלת בטוקומני (לוחצים עליה Play פעם אחת). לא לוחצים עליה Stop, כי היא לא חוזרת לפעול לבד, ולא מעלים אליה אקסל דרך עריכת הרשימה: זה מוחק את כל אנשי הקשר שבה.',
                          en: "The dialer rings only while List 2 is playing in Tokomni (press Play on it once). Never press Stop on it, because it does not start again by itself, and never upload a sheet into it through the list's edit: that wipes every contact in it." },
  'dialer.testersHead': { he: 'אנשי הבדיקה בבר כוכבא 23', en: 'Test people in Bar Kochba 23' },
  'dialer.flat':        { he: 'דירה {unit}', en: 'flat {unit}' },
  'dialer.rowDebt':     { he: 'יענה סוכן מעקב החובות: {amount}, שיחה {attempt} מתוך 4',
                          en: 'The debt agent answers: {amount}, call {attempt} of 4' },
  'dialer.rowIntake':   { he: 'יענה מיכאל, סוכן קליטת הפניות ({why})',
                          en: 'Michael, the intake agent, answers ({why})' },
  'dialer.whyNotListed':  { he: 'לא ברשימת החייבים לחיוג', en: 'not on the debt call list' },
  'dialer.whyTwoRows':    { he: 'שתי שורות על המספר הזה ברשימה', en: 'two rows on this number on the list' },
  'dialer.whyNothingOwed':{ he: 'לא חייב כלום', en: 'owes nothing' },
  'dialer.noTesters':   { he: 'אין כרגע בבניין הבדיקה איש בדיקה עם מספר ישראלי.',
                          en: 'Nobody in the test building has an Israeli test number right now.' },
  'dialer.attemptsNote':{ he: 'כל שיחה עם סוכן מעקב החובות נספרת כניסיון. אחרי 4 ניסיונות האדם יוצא מרשימת החייבים לחיוג, ואז עונה לו מיכאל.',
                          en: 'Every call with the debt agent counts as an attempt. After 4, the person leaves the debt call list, and Michael answers instead.' },
  'dialer.off':         { he: 'טוקומני לא מחובר: TOKOMNI_TOKEN ו-TOKOMNI_CAMPAIGN_ID לא מוגדרים ב-Vercel.',
                          en: 'Tokomni is not connected: TOKOMNI_TOKEN and TOKOMNI_CAMPAIGN_ID are not set in Vercel.' },
  'dialer.closed':      { he: 'מחוץ לשעות החיוג. החייגן מתקשר בכל שעה, ולכן הדף שולח רק בימים א׳–ה׳ בין 09:00 ל-19:00, לפי שעון ישראל, ולא בשישי ובשבת. עכשיו בישראל: {now}.',
                          en: 'Outside calling hours. The dialer rings at any hour, so this page sends only Sunday to Thursday 09:00-19:00, Israel time, never on Friday or Saturday. In Israel it is now {now}.' },
  'dialer.sent':        { he: '{number} נכנס ל-List 2 (טוקומני ענה {status}: {answer}). החייגן מתקשר אליו עכשיו, וכשיענו, על הקו יהיה {who}.',
                          en: '{number} went into List 2 (Tokomni answered {status}: {answer}). The dialer is ringing it now, and when it is answered, {who} is on the line.' },
  'dialer.whoDebt':     { he: 'סוכן מעקב החובות, מול {name} ({amount})', en: 'the debt agent, for {name} ({amount})' },
  'dialer.whoIntake':   { he: 'מיכאל, סוכן קליטת הפניות', en: 'Michael, the intake agent' },
  'dialer.noRing':      { he: 'לא מצלצל תוך דקה? אולי List 2 עצורה (Play בטוקומני), או שהמספר עוד ב-List 2 משליחה קודמת. מזהה הליד: {id}',
                          en: 'No ring within a minute? List 2 may be stopped (Play in Tokomni), or the number may still be in List 2 from an earlier send. Lead id: {id}' },
  'dialer.errHttp':     { he: 'לא נשלח ל-{number}: טוקומני סירב ({status}: {answer}).',
                          en: 'Not sent to {number}: Tokomni refused it ({status}: {answer}).' },
  // 25 is TOKOMNI_WAIT_MS in lib/dialer.ts. On 16 Nov a press Tokomni never answered still rang.
  'dialer.errNet':      { he: 'טוקומני לא ענה תוך 25 שניות ({answer}), אז לא ברור אם {number} נכנס. ייתכן שכן: חכו דקה לצלצול לפני שלוחצים שוב, כדי שלא יחייגו אליו פעמיים.',
                          en: 'Tokomni did not answer within 25 seconds ({answer}), so it is unclear whether {number} went in. It may have: wait a minute for the ring before pressing again, so it is not rung twice.' },
  'dialer.errDb':       { he: 'לא נשלח ל-{number}: הבדיקה מול רשימת הדיירים נכשלה ({answer}).',
                          en: 'Not sent to {number}: the check against the residents failed ({answer}).' },
  'dialer.errTenant':   { he: 'לא נשלח: {number} רשום לדייר ב{building}. כאן מחייגים רק לאנשי בניין הבדיקה ולמספרים שאינם של דיירים.',
                          en: "Not sent: {number} is on file for a tenant in {building}. This page rings only the test building's people and numbers that are no tenant's." },
  'dialer.errNumber':   { he: '"{typed}" אינו מספר ישראלי.', en: '"{typed}" is not an Israeli number.' },

  // --- the dialer (feature 23, 25 Nov) ----------------------------------------
  'dial.title':        { he: 'חייגן', en: 'Dialer' },
  'dial.blurb':        { he: 'מסמנים דיירים שחייבים ולוחצים "חייג". החייגן של אומני מתקשר אליהם אחד אחרי השני, ומי שעונה מדבר עם מיכאל על החוב. אפשר לסגור את הדף: החיוג ממשיך עד שהרשימה נגמרת, עד סוף שעות החיוג או עד שלוחצים "עצור".',
                         en: "Tick tenants who owe and press Call. Omni's dialer rings them one after another, and whoever picks up talks to Michael about their debt. You can close this page: calling carries on until the list is done, calling hours end, or someone presses Stop." },
  'dial.tabTenants':   { he: 'חיוג לדיירים', en: 'Call tenants' },
  'dial.tabTest':      { he: 'שיחות בדיקה', en: 'Test calls' },
  'dial.nowIdle':      { he: 'הקו של הבוט פנוי', en: "The bot's line is free" },
  'dial.nowSending':   { he: 'שולח את {name} לחייגן', en: 'Sending {name} to the dialer' },
  'dial.nowRinging':   { he: 'מצלצל ל{name} (מ-{since})', en: 'Ringing {name} (since {since})' },
  'dial.nowTalking':   { he: 'מיכאל מדבר עכשיו עם {name} (מ-{since})', en: 'Michael is talking to {name} (since {since})' },
  'dial.waitingLine':  { he: 'ממתינים בתור: {n}', en: '{n} waiting' },
  'dial.noneWaiting':  { he: 'אין אף אחד בתור', en: 'Nobody is waiting' },
  'dial.scheduledLine': { he: 'ניסיונות חוזרים שמחכים לשעה שלהם: {n}', en: '{n} next tries waiting for their time' },
  'dial.stop':         { he: 'עצור', en: 'Stop' },
  'dial.stopNote':     { he: 'מבטל את כל מי שעוד ממתין, וגם את הניסיונות החוזרים שמחכים לשעה שלהם. שיחה שכבר מצלצלת או מתנהלת ממשיכה עד הסוף.',
                         en: 'Cancels everyone still waiting, and the next tries waiting for their time. A call already ringing or under way runs to its end.' },
  'dial.working':      { he: 'רגע…', en: 'One moment…' },
  'dial.resume':       { he: 'המשך', en: 'Resume' },
  'dial.paused':       { he: 'החייגן עצר: 5 שיחות ברצף לא הגיעו לאף אחד. זה בדרך כלל אומר שהחייגן של אומני או הקו של הבוט (208) לא עובדים, ולא שחמישה דיירים לא ענו. כדאי לבדוק מול אומני, ואז ללחוץ "המשך".',
                         en: "The dialer paused: 5 calls in a row reached nobody. That usually means Omni's dialer or the bot's line (208) is down, not that five tenants ignored the call. Check with Omni, then press Resume." },
  'dial.pausedTokomni':{ he: 'החייגן עצר: טוקומני סירב לשיחה האחרונה ({why}), אז שאר התור לא נשלח, כדי שלא יידחה אחד אחרי השני. כדאי לבדוק מול אומני, ואז ללחוץ "המשך".',
                         en: "The dialer paused: Tokomni refused the last call ({why}), so the rest of the queue was held back rather than refused one by one. Check with Omni, then press Resume." },
  'dial.pausedAuto':   { he: 'החייגן עצר: 5 שיחות ברצף לא נענו. הוא ימשיך לבד ב-{at}, ואפשר גם ללחוץ "המשך" כבר עכשיו.',
                         en: 'The dialer paused: 5 calls in a row reached nobody. It carries on by itself at {at}, or press Resume now.' },
  'dial.pausedNextDay':{ he: 'החייגן עצר שוב: גם אחרי שהמשיך לבד, אף שיחה לא נענתה. כדי שקו תקול לא ינצל את הניסיונות של הדיירים, הוא ימשיך לבד רק מחר. אם הקו תקין, אפשר ללחוץ "המשך".',
                         en: "The dialer paused again: after it carried on by itself, still no call was answered. So that a line that is down does not use up tenants' tries, it carries on by itself only tomorrow. If the line is fine, press Resume." },
  'dial.pausedTokomniAuto': { he: 'החייגן עצר: טוקומני סירב לשיחה האחרונה ({why}), אז שאר התור לא נשלח, כדי שלא יידחה אחד אחרי השני. החייגן בודק מול אומני כל 10 דקות וממשיך לבד ברגע שהם עונים כרגיל. אפשר גם ללחוץ "המשך".',
                         en: 'The dialer paused: Tokomni refused the last call ({why}), so the rest of the queue was held back rather than refused one by one. It checks with Omni every 10 minutes and carries on by itself once they answer normally, or press Resume.' },
  'dial.closed':       { he: 'מחוץ לשעות החיוג: מתקשרים בימים א׳–ה׳ 09:00–19:00, לפי שעון ישראל, ולא בשישי ובשבת. עכשיו בישראל: {now}. מי שעוד ממתין בתור מבוטל, ואפשר לבחור אותו שוב מחר. ניסיון חוזר שהגיע זמנו מחכה לשעות החיוג הבאות.',
                         en: 'Outside calling hours: calls go out Sunday to Thursday 09:00-19:00, Israel time, never on Friday or Saturday. In Israel it is now {now}. Anyone still waiting is cancelled, and can be picked again tomorrow. A next try that falls due waits for the next calling hours.' },
  'dial.errNotConnected': { he: 'החייגן לא מחובר: לשרת של מיכאל חסרים TOKOMNI_TOKEN או TOKOMNI_CAMPAIGN_ID, ולכן מי שהמתין בוטל.',
                            en: "The dialer is not connected: Michael's server is missing TOKOMNI_TOKEN or TOKOMNI_CAMPAIGN_ID, so everyone waiting was cancelled." },
  'dial.errLine':      { he: 'אי אפשר היה לבדוק ב-Vapi אם הקו של הבוט פנוי ({why}), אז אף אחד לא נשלח. החייגן ינסה שוב בעוד 15 שניות.',
                         en: "Could not check with Vapi whether the bot's line is free ({why}), so nobody was sent. The dialer tries again in 15 seconds." },
  'dial.errTick':      { he: 'החייגן נתקל בשגיאה ({why}). הוא ינסה שוב בעוד 15 שניות.',
                         en: 'The dialer hit an error ({why}). It tries again in 15 seconds.' },
  'dial.errDb':        { he: 'משהו השתבש מול מסד הנתונים ({why}). שום דבר לא השתנה.',
                         en: 'Something went wrong with the database ({why}). Nothing changed.' },
  'dial.queued':       { he: 'נכנסו לתור: {n}. השיחה הראשונה יוצאת תוך כ-15 שניות.',
                         en: '{n} added to the queue. The first call goes out within about 15 seconds.' },
  'dial.notQueued':    { he: 'לא נכנסו {n}: {why}', en: '{n} not added: {why}' },
  'dial.noneQueued':   { he: 'אף אחד לא נכנס לתור: {why}', en: 'Nobody was added: {why}' },
  'dial.noneTicked':   { he: 'לא סומן אף דייר.', en: 'No tenant was ticked.' },
  'dial.hoursRefused': { he: 'מחוץ לשעות החיוג, אז אף אחד לא נכנס לתור.', en: 'Outside calling hours, so nobody was added.' },
  'dial.stopped':      { he: 'נעצר. {n} שהמתינו בתור בוטלו. שיחה שכבר מצלצלת או מתנהלת ממשיכה עד הסוף.',
                         en: 'Stopped. {n} waiting were cancelled. A call already ringing or under way runs to its end.' },
  'dial.resumed':      { he: 'החייגן ממשיך.', en: 'The dialer carries on.' },
  // 17 Dec, migration 056: a number taken off the Dialer by whoever is signed in, and put back.
  'dial.dnc':          { he: 'לא להתקשר', en: "Don't call" },
  'dial.dncNote':      { he: 'ביקשו שלא נתקשר? המספר יורד מרשימת החיוג, ושיחה שמחכה לו מתבטלת. אפשר להחזיר אותו בכל רגע.',
                         en: 'Asked not to be called? The number comes off the Dialer, and a call waiting for it is cancelled. It can be put back at any time.' },
  'dial.dncOff':       { he: 'החזר לחיוג', en: 'Allow calls' },
  'dial.dncOffNote':   { he: 'המספר חוזר לרשימת החיוג, ואפשר שוב לחייג אליו.', en: 'The number goes back on the list and can be called again.' },
  'dial.dncSet':       { he: 'המספר סומן "לא להתקשר", והחייגן לא יתקשר אליו יותר.',
                         en: "The number is marked don't call, and the Dialer will not call it again." },
  'dial.dncCancelled1': { he: 'השיחה שחיכתה לו בוטלה.', en: 'The call waiting for it was cancelled.' },
  'dial.dncCancelledN': { he: '{n} שיחות שחיכו לו בוטלו.', en: '{n} calls waiting for it were cancelled.' },
  'dial.dncCleared':   { he: 'המספר חזר לרשימת החיוג.', en: 'The number is back on the Dialer.' },
  'dial.dncMissing':   { he: 'המספר הזה לא נמצא ברשימה, ושום דבר לא השתנה.', en: 'That number is not on the list. Nothing changed.' },
  'dial.dncBy':        { he: 'סומן ע״י {who}, {at}', en: 'marked by {who}, {at}' },
  'dial.cardWaiting':  { he: 'ממתינים בתור', en: 'Waiting' },
  'dial.cardSent':     { he: 'חויגו היום', en: 'Called today' },
  'dial.cardAnswered': { he: 'ענו', en: 'Answered' },
  'dial.cardNoAnswer': { he: 'לא ענו', en: 'No answer' },
  'dial.todayHead':    { he: 'השיחות של היום', en: "Today's calls" },
  // The day filter (3 Dec): the cards and the calls under the list follow the day picked here.
  'dial.dayNav':       { he: 'יום', en: 'Day' },
  'dial.dayToday':     { he: 'היום', en: 'Today' },
  'dial.dayYesterday': { he: 'אתמול', en: 'Yesterday' },
  'dial.dayPick':      { he: 'תאריך', en: 'Date' },
  'dial.cardSentYesterday': { he: 'חויגו אתמול', en: 'Called yesterday' },
  'dial.cardSentOn':   { he: 'חויגו ב-{day}', en: 'Called on {day}' },
  'dial.yesterdayHead': { he: 'השיחות של אתמול', en: "Yesterday's calls" },
  'dial.dayHead':      { he: 'השיחות ב-{day}', en: 'Calls on {day}' },
  'dial.dayEmpty':     { he: 'לא היו שיחות ביום הזה.', en: 'No calls that day.' },
  'dial.colPressed':   { he: 'מתי', en: 'When' },
  'dial.colBy':        { he: 'מי לחץ', en: 'By' },
  'dial.colCall':      { he: 'השיחה', en: 'Call' },
  'dial.openCall':     { he: 'לשיחה', en: 'Open' },
  'dial.tryN':         { he: 'ניסיון {n} מתוך {max}', en: 'try {n} of {max}' },
  'dial.talkedNoOutcome': { he: 'דיבר עם מיכאל, בלי תוצאה רשומה', en: 'Talked to Michael, no outcome logged' },
  'dial.listHead':     { he: 'מי חייב', en: 'Who owes' },
  'dial.noPhoneHead':  { he: 'דירות חייבות בלי טלפון ב-OXS', en: 'Flats that owe, with no phone in OXS' },
  'dial.noPhoneNote':  { he: 'הדירות האלה חייבות, אבל ב-OXS אין להן אף מספר טלפון ישראלי, לא ברשומת החוב ולא ברשימת הדיירים של הדירה, אז אין למי לחייג. כשמוסיפים ב-OXS טלפון של הדייר, הבעלים או המנהל של הדירה, היא עוברת לרשימה למעלה תוך כשעה.',
                         en: 'These flats owe, but OXS has no Israeli phone number for them, neither in the debt record nor in the flat\'s tenant list, so nobody can be called about them. Once a phone is added in OXS for the flat\'s tenant, owner or manager, it moves to the list above within about an hour.' },
  'dial.noPhoneCount': { he: '{n} דירות · {total} חוב', en: '{n} flats · {total} owed' },
  'dial.listCount':    { he: '{n} דיירים · {total} חוב', en: '{n} tenants · {total} owed' },
  'dial.search':       { he: 'חיפוש לפי שם, טלפון או בניין', en: 'Search by name, phone or building' },
  'dial.unit':         { he: 'דיירים', en: 'tenants' },
  'dial.callSelected': { he: 'חייג למסומנים', en: 'Call selected' },
  'dial.call':         { he: 'חייג', en: 'Call' },
  'dial.adding':       { he: 'מוסיף לתור…', en: 'Adding…' },
  'dial.selectAll':    { he: 'סימון כל הדיירים בעמוד', en: 'Tick everyone on this page' },
  'dial.pick':         { he: 'סימון {name}', en: 'Tick {name}' },
  'dial.flats':        { he: 'דירה {units}', en: 'flat {units}' },
  'dial.flatsMany':    { he: 'דירות {units}', en: 'flats {units}' },
  'dial.never':        { he: 'עוד לא חויג', en: 'Not called yet' },
  'dial.calledBefore': { he: 'חויג בעבר', en: 'Called before' },
  'dial.triesUsed':    { he: 'נוצלו {n} מתוך {max} ניסיונות', en: '{n} of {max} tries used' },
  'dial.months1':      { he: 'חודש אחד', en: '1 month' },
  'dial.months2':      { he: 'חודשיים', en: '2 months' },
  'dial.monthsN':      { he: '{n} חודשים', en: '{n} months' },
  'dial.callName':     { he: 'חייג ל{name}', en: 'Call {name}' },
  'dial.empty':        { he: 'אף אחד לא חייב כרגע.', en: 'Nobody owes anything right now.' },
  'dial.emptySearch':  { he: 'אף דייר לא תואם ל"{q}".', en: 'No tenant matches “{q}”.' },
  'dial.emptyFilter':  { he: 'אין חייבים בסינון הזה.', en: 'Nobody owes under this filter.' },
  // Owners or renters (21 Dec, Yariv): the filter beside the months, by the role OXS gives.
  'dial.roleOwners':   { he: 'בעלים', en: 'Owners' },
  'dial.roleRenters':  { he: 'שוכרים', en: 'Renters' },
  'dial.rules':        { he: 'מיכאל מקבל את הסכום והחודשים של כל דייר, כמו בשיחות הבדיקה. שיחה שאף אחד לא ענה לה תוך 2 דקות נרשמת "לא ענה" ונספרת כניסיון. כשאין מענה, מיכאל מנסה שוב בעצמו כעבור שעתיים, רק בשעות החיוג, עד 4 ניסיונות לחוב. אם יש תקלה במערכת של אומני, החייגן שולח את השיחה שוב אחרי דקה, ואם התקלה נמשכת, הוא עוצר, בודק מול אומני כל 10 דקות וממשיך לבד כשהם עונים כרגיל. אחרי 5 שיחות ברצף שלא נענו, החייגן עוצר לחצי שעה וממשיך לבד; אם גם אחרי זה אף שיחה לא נענית, הוא ממשיך לבד רק למחרת. אפשר תמיד ללחוץ "המשך" לפני כן. שיחה שלא נשלחה לא נספרת כניסיון. מי שביקש שלא יתקשרו אליו, או ששילם בינתיים, מדולג.',
                         en: "Michael is given each tenant's amount and months, as on the test calls. A call nobody picks up within 2 minutes is marked no answer and counts as a try. When nobody answers, Michael tries again by himself two hours later, only in calling hours, up to 4 tries per debt. If Omni's system has an error, the dialer sends the call again a minute later, and if the error continues, it pauses, checks with Omni every 10 minutes and carries on by itself once they answer normally. After 5 calls in a row that nobody answered, the dialer pauses for half an hour and carries on by itself; if still no call is answered after that, it carries on by itself only the next day. Resume can always be pressed sooner. A call that was never sent does not count as a try. Anyone who asked not to be called, or who has paid since, is skipped." },
  'dial.st.waiting':   { he: 'ממתין בתור', en: 'Waiting' },
  'dial.st.scheduled': { he: 'ניסיון חוזר', en: 'Next try' },
  'dial.nextTry':      { he: 'ב-{at}', en: 'at {at}' },
  'dial.st.sending':   { he: 'נשלח לחייגן', en: 'Sending' },
  'dial.st.ringing':   { he: 'מצלצל', en: 'Ringing' },
  'dial.st.answered':  { he: 'בשיחה עם מיכאל', en: 'Talking to Michael' },
  'dial.st.done':      { he: 'הסתיים', en: 'Done' },
  'dial.st.noAnswer':  { he: 'לא ענה', en: 'No answer' },
  'dial.st.skipped':   { he: 'דולג', en: 'Skipped' },
  'dial.st.failed':    { he: 'לא נשלח', en: 'Not sent' },
  'dial.st.cancelled': { he: 'בוטל', en: 'Cancelled' },
  'dial.why.number':   { he: 'המספר לא ישראלי', en: 'not an Israeli number' },
  'dial.why.queued':   { he: 'כבר בתור', en: 'already in the queue' },
  'dial.why.today':    { he: 'כבר חויג היום', en: 'already called today' },
  'dial.why.unknown':  { he: 'אין דייר עם המספר הזה', en: 'no tenant has this number' },
  'dial.why.dnc':      { he: 'ביקש שלא יתקשרו אליו', en: 'asked not to be called' },
  'dial.why.paid':     { he: 'כבר לא חייב', en: 'no longer owes' },
  'dial.why.tries':    { he: 'כבר היו 4 ניסיונות', en: 'already had 4 tries' },
  'dial.why.eligible': { he: 'כבר לא ברשימה לחיוג (שילם, ביקש שלא יתקשרו אליו, או 4 ניסיונות)',
                         en: 'no longer on the call list (paid, asked not to be called, or 4 tries)' },
  'dial.why.shared':   { he: 'שני דיירים חייבים על אותו מספר, ומיכאל לא יידע על חוב של מי מדובר',
                         en: 'two tenants owe on this one number, so Michael could not tell whose debt it is' },
  'dial.why.hours':    { he: 'שעות החיוג נגמרו', en: 'calling hours ended' },
  'dial.why.notConnected': { he: 'החייגן לא מחובר', en: 'the dialer is not connected' },
  'dial.why.lost':     { he: 'השליחה לחייגן לא הסתיימה', en: 'the send to the dialer never finished' },
  'dial.why.noReport': { he: 'לא הגיע סיכום שיחה', en: 'no end-of-call report came' },
  'dial.why.stopped':  { he: 'נעצר ידנית', en: 'stopped by hand' },
  'dial.why.answered': { he: 'הדייר ענה לשיחה', en: 'the tenant picked up' },
  'dial.why.redialOff': { he: 'הניסיונות החוזרים כובו', en: 'next tries were switched off' },
  'dial.why.off':      { he: 'החייגן כובה', en: 'the dialer was switched off' },
  'dial.why.refused':  { he: 'טוקומני סירב', en: 'Tokomni refused it' },
  // Migration 052 (13 Dec): a server error from Omni's system gets one more send a minute later.
  'dial.resend':       { he: 'תקלה במערכת של אומני, שולחים שוב בעוד כדקה', en: "Omni's system had an error; sending again in about a minute" },
  // Feature 24 (25 Nov): the amounts are OXS's own, and a number can be typed and called.
  'dial.special1':     { he: 'תשלום מיוחד', en: 'special payment' },
  'dial.specialN':     { he: '{n} תשלומים מיוחדים', en: '{n} special payments' },
  'dial.oxsNote':      { he: 'הסכומים הם החוב שבפיגור לפי OXS, כולל שנים קודמות ותשלומים מיוחדים, בלי החודש הנוכחי. עודכן ב-{at}, ונבדק שוב מול OXS רגע לפני כל שיחה.',
                         en: 'The amounts are the overdue debt as OXS has it, earlier years and special payments included, without this month. Updated {at}, and checked with OXS again just before each call.' },
  'dial.oxsLoading':   { he: 'החובות מ-OXS עוד נטענים: נשארו {n} דירות. עד שזה נגמר, חלק מהסכומים הם עוד ההערכה הקודמת.',
                         en: 'The debts from OXS are still loading: {n} flats to go. Until then some amounts are still the old estimate.' },
  'dial.oxsStale':     { he: 'החובות מ-OXS לא התעדכנו מאז {at} ({why}). הם ייבדקו שוב מול OXS רגע לפני כל שיחה.',
                         en: 'The debts from OXS have not updated since {at} ({why}). Each is checked with OXS again just before its call.' },
  'dial.oxsNever':     { he: 'החובות עוד לא נקראו מ-OXS.', en: 'The debts have not been read from OXS yet.' },
  'dial.typedLabel':   { he: 'חיוג למספר', en: 'Call a number' },
  // Short: the field is narrow on a phone, and its label already says what it is for.
  'dial.typedHint':    { he: 'למשל 050-1234567', en: 'e.g. 050-1234567' },
  'dial.typedNote':    { he: 'החוב של המספר נבדק ב-OXS ברגע הלחיצה, ומיכאל מדבר איתו עליו. מספר בלי חוב בפיגור ב-OXS לא מחויג.',
                         en: "The number's debt is checked in OXS at the press, and Michael talks to them about it. A number with no overdue debt in OXS is not called." },
  'dial.typedBad':     { he: 'זה לא נראה כמו מספר ישראלי.', en: 'That does not look like an Israeli number.' },
  'dial.typedNoDebt':  { he: 'ל-{phone} אין חוב בפיגור ב-OXS, אז הוא לא נכנס לתור.',
                         en: '{phone} has no overdue debt in OXS, so it was not added.' },
  'dial.typedOxs':     { he: 'לא הצלחנו לבדוק את המספר ב-OXS ({why}), אז הוא לא נכנס לתור. אפשר לנסות שוב.',
                         en: 'Could not check the number in OXS ({why}), so it was not added. Try again.' },
  // What the debt agent logged at the end of the call (log_call_outcome, migration 004).
  'outcome.authorized':    { he: 'אישר תשלום', en: 'Agreed to pay' },
  'outcome.promised':      { he: 'הבטיח לשלם', en: 'Promised to pay' },
  'outcome.disputed':      { he: 'טוען שהחוב לא נכון', en: 'Disputes the debt' },
  'outcome.refused':       { he: 'סירב לשלם', en: 'Refused to pay' },
  'outcome.transferred':   { he: 'הועבר לנציג', en: 'Passed to a representative' },
  'outcome.voicemail':     { he: 'תא קולי', en: 'Voicemail' },
  'outcome.wrongParty':    { he: 'ענה מישהו אחר', en: 'Someone else answered' },
  'outcome.notHandedOver': { he: 'לא היה ברשימה לחיוג', en: 'Was not on the call list' },
  'outcome.noAnswer':      { he: 'לא ענה', en: 'No answer' },
  'outcome.officeToContact': { he: 'המשרד יחזור אליו', en: 'The office will call back' },

  // --- generic ------------------------------------------------------------
  'generic.none':   { he: '—', en: '—' },
} satisfies Record<string, Entry>;

export type Key = keyof typeof S;

/**
 * `t('debts.openIn', { month: '2026-07' })`.
 *
 * Placeholders are `{name}`. A missing one is left in the string rather than
 * blanked: a visible `{month}` in the interface is a bug somebody reports, and
 * an empty gap is a bug nobody notices.
 */
export function translator(locale: Locale) {
  return function t(key: Key, vars?: Record<string, string | number>) {
    let out: string = S[key][locale];
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        out = out.split('{' + k + '}').join(String(v));
      }
    }
    return out;
  };
}

export type T = ReturnType<typeof translator>;

/** A database status/urgency code rendered as a word. Unknown codes pass through. */
export function label(t: T, prefix: 'status' | 'urgency' | 'via' | 'direction' | 'type' | 'reason',
                      code?: string | null) {
  if (!code) return '—';
  const key = `${prefix}.${code}` as Key;
  return key in S ? t(key) : code;
}

/** How a call ended, as words. `transfer:hardship` reads "passed to the team ·
 *  hardship"; an `error:` code reads as a technical error, the code itself in
 *  the title for whoever needs it. */
export function disposition(t: T, code?: string | null) {
  if (!code) return '—';
  if (code.startsWith('transfer:')) return t('disp.transfer') + ' · ' + label(t, 'reason', code.slice(9));
  if (code.startsWith('error:')) return t('disp.error');
  return label(t, 'disp' as any, code);
}
