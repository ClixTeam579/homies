// The hand-over rules of the minute ticker ("Homies — Chatwoot handback"), in one place.
//
//   "Handovers to check" and "Waiting for a person?"   scripts/n8n_handback_escalate.py
//   "Decide what to tell" in "Homies — Bot health watch" scripts/n8n_bot_health.py (neverPaged)
//   scripts/check_handover_sweep.test.ts                  CI, on every PR to main
//
// The scripts paste this whole file ahead of a one-line call in each Code node, so it holds
// function declarations only: no imports, no exports, nothing at the top level that runs.
//
// 3 Dec 2026, chat #135. A hand-over is ANSWERED when a person (a Chatwoot user) sends the
// resident a public reply after it started. It used to be "waiting_since is empty", and Chatwoot
// 4.16.2 clears waiting_since on the agent bot's replies too. The bot keeps answering while a
// hand-over waits (the owner's decision, 3 Sep), so the 09:00 sweep read every after-hours
// hand-over as answered, marked it served and paged nobody: 5 dropped on 1-2 Dec. The test pins
// that no code here reads waiting_since again.
//
// 14 Dec 2026, chats 223 and 224 (receipts v1). On WhatsApp the reply must also have REACHED the
// resident: WhatsApp's receipt says delivered or read. Two Dialer hand-overs went to tenants who had
// never written on WhatsApp; a person sent each a template, WhatsApp accepted it ("sent") and never
// delivered it, and the sweep closed both hand-overs a minute later, labels and all.

// --- labels in Hebrew (6 Dec) ---
// 6 Dec (Homies' onboarding meeting: the labels in Hebrew): Chatwoot shows each label by its Hebrew name, and
// the code keeps its English key. labelKey() reads a Hebrew name, or the old English one, as the key, and
// labelHe() writes a key as its Hebrew name. The same three functions sit in every Code node that reads or
// writes a label (scripts/n8n_labels_he.py pastes them; scripts/check_labels_he.test.ts holds them equal).
function labelNames() {
  return { 'handover': 'הועבר-לנציג', 'handover-collections': 'הועבר-לגבייה', 'handover-operations': 'הועבר-לתפעול',
           'handover-management': 'הועבר-להנהלה', 'handover-service': 'הועבר-לשירות', 'after-hours': 'מחוץ-לשעות',
           'escalated': 'לא-נענה-בזמן', 'bank-transfer': 'העברה-בנקאית', 'bot-off': 'בוט-כבוי' };
}
function labelKey(label) {
  const names = labelNames();
  return Object.keys(names).find((key) => names[key] === label) || label;
}
function labelHe(key) {
  return labelNames()[key] || key;
}
// --- end labels ---

// Israel's clock at a moment: day ('Sun'..'Sat'), hour 0-23, minute.
function israelClock(ms) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const part = (type) => (parts.find((p) => p.type === type) || {}).value;
  return { day: part('weekday'), hour: Number(part('hour')) % 24, minute: Number(part('minute')) };
}

// Office hours: Sunday to Thursday, 09:00-17:00 Israel time. The same line as the
// sub-workflow's (scripts/n8n_handover.py): change one, change both.
function inOfficeHours(ms) {
  const t = israelClock(ms);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'].includes(t.day) && t.hour >= 9 && t.hour < 17;
}

// An open conversation carrying the `handover` label (הועבר-לנציג).
function isOpenHandover(conv) {
  const c = conv || {};
  return c.status === 'open' && Array.isArray(c.labels) && c.labels.map(labelKey).includes('handover');
}

// A stamp (custom attribute) as ms; NaN when it is missing or not a date.
function stampMs(conv, key) {
  const v = ((conv || {}).custom_attributes || {})[key];
  return v ? Date.parse(String(v)) : NaN;
}

// A WhatsApp conversation: there WhatsApp reports what became of each message (sent, delivered,
// read, failed). The Voice inbox reports nothing after "sent".
function isWhatsapp(conv) {
  return (((conv || {}).meta || {}).channel) === 'Channel::Whatsapp';
}

// A message from our side reached the resident. On WhatsApp only WhatsApp's receipt says so:
// delivered or read. "sent" means WhatsApp accepted it and no more: a template to a tenant who
// never wrote can stay "sent" for good (14 Dec, chats 223 and 224), and a refusal can turn it
// "failed" minutes later (29 Nov, chats 114 and 117, after the sweep had closed them). A receipt
// that never comes keeps the hand-over open: loud, never silent. Elsewhere, anything not refused.
function reachedResident(m, conv) {
  if (isWhatsapp(conv)) return m.status === 'delivered' || m.status === 'read';
  return m.status !== 'failed';
}

// A person answered the resident: a public reply from a Chatwoot user (not the agent bot, not a
// private note) sent at or after the hand-over's start, that reached the resident (above). With no
// start there is no "after", so nothing counts and the hand-over stays loud (it gets paged).
function personAnswered(messages, sinceMs, conv) {
  if (!Number.isFinite(sinceMs)) return false;
  const since = Math.floor(sinceMs / 1000);
  return (messages || []).some((m) => !!m && m.message_type === 1 && !m.private
    && (m.sender || {}).type === 'user' && Number(m.created_at) >= since && reachedResident(m, conv));
}

// What the sweep does about one hand-over now, from its messages: null, or { mode, waiting_minutes }.
//   served     a person answered: the hand-over is over, at any hour (no note; its labels go)
//   page       never paged and nobody answered: office hours only, so the 09:00 sweep
//   escalate1  an emergency paged 10+ minutes ago, at level 0: team again + Management
//   escalate2  an emergency paged 15+ minutes ago, at level 1: every team; the last step
// Any other reason is paged once and then left for the team to work through (14 Sep).
function waitingDecision(conv, messages, nowMs) {
  if (!isOpenHandover(conv)) return null;
  if (personAnswered(messages, stampMs(conv, 'handover_at'), conv)) return { mode: 'served', waiting_minutes: null };
  if (!inOfficeHours(nowMs)) return null;
  const paged = stampMs(conv, 'handover_paged_at');
  if (!Number.isFinite(paged)) return { mode: 'page', waiting_minutes: null };
  const ca = conv.custom_attributes || {};
  if (String(ca.handover_reason || '') !== 'emergency') return null;
  const minutes = (nowMs - paged) / 60000;
  const level = Number(ca.handover_escalation || 0);
  if (level === 0 && minutes >= 10) return { mode: 'escalate1', waiting_minutes: Math.round(minutes) };
  if (level === 1 && minutes >= 15) return { mode: 'escalate2', waiting_minutes: Math.round(minutes) };
  return null;
}

// Whose messages the sweep reads this minute. Reading every open hand-over every minute would
// store about 30 KB a hand-over in every run, so only those whose answer can change anything:
//   - in office hours, one never paged (page it, unless a person answered) and an emergency
//     still on the ladder;
//   - at any hour, one with activity in the last 30 minutes, since a person's reply is activity.
function worthReading(conv, nowMs) {
  if (!isOpenHandover(conv)) return false;
  if (inOfficeHours(nowMs)) {
    if (!Number.isFinite(stampMs(conv, 'handover_paged_at'))) return true;
    const ca = conv.custom_attributes || {};
    if (String(ca.handover_reason || '') === 'emergency' && Number(ca.handover_escalation || 0) < 2) return true;
  }
  return nowMs - Number(conv.last_activity_at || 0) * 1000 <= 30 * 60000;
}

// The conversations in "Fetch waiting handovers": one item per page, each Chatwoot's
// { data: { meta, payload } }. A conversation on two pages (activity reorders the list
// between reads) is kept once.
function conversationsIn(pages) {
  const byId = new Map();
  for (const page of pages || []) {
    const payload = ((((page || {}).json || {}).data) || {}).payload;
    for (const c of Array.isArray(payload) ? payload : []) if (c && !byId.has(c.id)) byId.set(c.id, c);
  }
  return [...byId.values()];
}

// Node "Handovers to check": one item per open hand-over worth reading this minute.
function handoversToCheck(pages, nowMs) {
  return conversationsIn(pages).filter((c) => worthReading(c, nowMs)).map((c) => ({ json: { conv_id: c.id } }));
}

// Node "Waiting for a person?": one item per hand-over to act on, for "Hand to a person".
// `reads` are "Read the messages"' items, Chatwoot's { meta, payload } per conversation; one
// that failed (no payload) is left for the next minute.
function waitingActions(pages, reads, nowMs) {
  const convs = new Map(conversationsIn(pages).map((c) => [c.id, c]));
  const out = [];
  const done = new Set();
  for (const read of reads || []) {
    const messages = ((read || {}).json || {}).payload;
    if (!Array.isArray(messages) || !messages.length) continue;
    const conv = convs.get(messages[0].conversation_id);
    if (!conv || done.has(conv.id)) continue;
    done.add(conv.id);
    const d = waitingDecision(conv, messages, nowMs);
    if (!d) continue;
    out.push({ json: { conv_id: conv.id, mode: d.mode,
                       phone: (((conv.meta || {}).sender || {}).phone_number) || '',
                       waiting_minutes: d.waiting_minutes } });
  }
  return out;
}

// For the bot health watch: an open hand-over the team was never told about, 10 minutes or more
// into office hours. The sweep pages within a minute of 09:00, or of the hand-over itself in
// office hours, so one of these means the sweep is broken again.
function neverPaged(conv, nowMs) {
  if (!isOpenHandover(conv)) return false;
  if (Number.isFinite(stampMs(conv, 'handover_paged_at'))) return false;
  if (!inOfficeHours(nowMs) || !inOfficeHours(nowMs - 10 * 60000)) return false;
  const at = stampMs(conv, 'handover_at');
  return !Number.isFinite(at) || nowMs - at >= 10 * 60000;
}
