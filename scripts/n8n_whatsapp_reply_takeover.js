// reply takeover v1 (14 Dec 2026; scripts/n8n_whatsapp_reply_takeover.py pastes this into Sort, and
// scripts/check_reply_takeover.test.ts runs it). The owner: "can we make when its assigned to a person the bot can
// still answer until the person starts to reply". Before, a person ON the chat silenced the bot: a chat given to Eden
// by a tag, or to anyone by hand, went quiet before she had said a word. Now only a person's REPLY does. The reply
// still assigns its writer (claimFor, template release v1), and it also puts the bot-off label (בוט-כבוי) on the
// chat; the switch below reads that label, the resolved status, and nothing about who holds the chat. A template
// is no reply (claimFor gives it no claim_user), so it adds no label. "Homies — Chatwoot handback" takes the label
// off after 15 quiet minutes, as it always did.
const BOT_OFF_HE = 'בוט-כבוי';
// The labels the chat needs after a person's typed reply: what it has plus bot-off, or null when it has bot-off
// already (POST /labels replaces the whole set, so the set is written whole, and only when it changes).
function replyLabels(claim, conv) {
  if (!claim || claim._claim !== true || claim.claim_user == null) return null;
  const have = (Array.isArray(conv.labels) ? conv.labels : []).map(String);
  return have.some((l) => l === BOT_OFF_HE || l === 'bot-off') ? null : have.concat([BOT_OFF_HE]);
}
function withReplyLabels(claim, body) {
  const labels = replyLabels(claim, (body || {}).conversation || {});
  return labels ? Object.assign({}, claim, { claim_labels: labels }) : claim;
}
// The on/off switch: label keys (labelKey() already applied) and the chat's status. Who holds the chat is not read.
function botStaysQuiet(conv, labelKeys) {
  return labelKeys.includes('bot-off') || conv.status === 'resolved';
}
