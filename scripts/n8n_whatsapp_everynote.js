// every note v1 (13 Dec 2026, Chatwoot conversation 199; the owner: "ok can we fix that"). `Let the team know` hands
// Hand to a person one note a turn: the bank transfer's, or else the first notify_team call. On 13 Dec Michael called
// notify_team twice in one reply (the phone number to service, the camera charge to collections) and told the tenant
// both were recorded; only the first reached Chatwoot. Every other notify_team call of the turn comes out of here as one
// item, in the order Michael made them, and `Let the team know the rest` hands each to Hand to a person, one at a time,
// after the reply has gone out. Fewer than two calls: nothing. Owned by scripts/n8n_whatsapp_everynote.py
// (scripts/check_everynote.test.ts).
const steps = (() => {
  try {
    return ($('Answer the resident').first().json.intermediateSteps || [])
      .filter((s) => ((s || {}).action || {}).tool === 'notify_team');
  } catch (e) {
    return [];
  }
})();
if (steps.length < 2) return [];
// What Michael gave the call, the way `Let the team know` reads it: an object, a JSON string, or either inside `input`.
const args = (s) => {
  try {
    let q = s.action.toolInput;
    if (typeof q === 'string') q = JSON.parse(q);
    if (q && q.input && typeof q.input === 'object') q = q.input;
    return q && typeof q === 'object' ? q : {};
  } catch (e) {
    return {};
  }
};
// The one `Let the team know` already took, by its own rule.
const first = steps.find((s) => String(args(s).reason || '') === 'bank_transfer') || steps[0];
const sort = $('Sort').first().json;
// The address `Let the team know` sends (address v2): what Who is writing? found for the number, every flat of it.
let address = '';
try {
  address = $('Who is writing?').all().map((i) => (i && i.json) || {}).filter((r) => r.building)
    .map((r) => String(r.building).trim() + (String(r.unit || '').trim() ? ', דירה ' + String(r.unit).trim() : ''))
    .join('; ');
} catch (e) {
  address = '';
}
return steps.filter((s) => s !== first).map((s) => {
  const o = args(s);
  return {
    json: {
      conv_id: sort.conv_id,
      phone: sort.to,
      reason: String(o.reason || 'other'),
      department: String(o.department || ''),
      description: String(o.description || sort.in_text || ''),
      address,
    },
  };
});
