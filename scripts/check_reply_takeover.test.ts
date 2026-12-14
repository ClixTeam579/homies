// 14 Dec: a person's reply turns the bot off, not a name on the chat (reply takeover v1;
// scripts/n8n_whatsapp_reply_takeover.py pastes scripts/n8n_whatsapp_reply_takeover.js into Sort). The owner: "can we
// make when its assigned to a person the bot can still answer until the person starts to reply". This runs the
// snippet exactly as it goes into n8n, with template release v1's claimFor beside it as Sort has it. Made-up chats only.
//   node --test scripts/check_reply_takeover.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A Windows checkout has CRLF line endings; what goes live is LF.
const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SNIPPET = read("./n8n_whatsapp_reply_takeover.js");
const CLAIM = read("./n8n_whatsapp_template_release.js");
const { claimFor, withReplyLabels, botStaysQuiet, replyLabels } = new Function(
  CLAIM + "\n" + SNIPPET + "\nreturn { claimFor, withReplyLabels, botStaysQuiet, replyLabels };")();

// Sort's own line, as the patcher writes it.
const sortClaim = (body: any) => { const claim = claimFor(body); return claim ? withReplyLabels(claim, body) : null; };

const yonatan = { id: 25, type: "user" };
const reply = (labels: string[], extra: Record<string, any> = {}) => ({
  event: "message_created", message_type: "outgoing", private: false, sender: yonatan,
  conversation: { id: 207, labels, meta: { assignee: { id: 18, type: "user" }, assignee_type: "User" } }, ...extra,
});

test("a person's typed reply: assigned as before, and בוט-כבוי joins the labels the chat has", () => {
  const out = sortClaim(reply(["הועבר-לנציג", "הועבר-לשירות"]));
  assert.equal(out._claim, true);
  assert.equal(out.claim_user, 25);
  assert.deepEqual(out.claim_labels, ["הועבר-לנציג", "הועבר-לשירות", "בוט-כבוי"]);
});

test("a reply in a chat already off writes no labels (POST /labels replaces the set; nothing to change)", () => {
  assert.equal(sortClaim(reply(["בוט-כבוי"])).claim_labels, undefined);
  assert.equal(sortClaim(reply(["bot-off"])).claim_labels, undefined);   // the old English name too
});

test("a reply in a chat with no labels at all", () => {
  assert.deepEqual(sortClaim(reply([])).claim_labels, ["בוט-כבוי"]);
  const noLabels = reply([]);
  delete (noLabels.conversation as any).labels;
  assert.deepEqual(sortClaim(noLabels).claim_labels, ["בוט-כבוי"]);
});

test("a staff template is no reply: no label, whatever it does to the assignment", () => {
  const tpl = { additional_attributes: { template_params: { name: "homies_request_followup_he" } } };
  const own = sortClaim(reply([], { ...tpl, sender: { id: 18, type: "user" } }));   // its sender holds the chat
  assert.equal(own.claim_user, null);
  assert.equal(own.claim_labels, undefined);
  const other = sortClaim(reply([], tpl));                                           // someone else holds it
  assert.equal(other._claim, undefined);
  assert.equal(other.claim_labels, undefined);
});

test("not claims, as before: a private note, the bot's own message, a tenant's message", () => {
  assert.equal(sortClaim(reply([], { private: true })), null);
  assert.equal(sortClaim(reply([], { sender: { id: 1, type: "agent_bot" } })), null);
  assert.equal(sortClaim(reply([], { message_type: "incoming", sender: { id: 9, type: "contact" } })), null);
  assert.equal(replyLabels(null, {}), null);
});

test("the switch: a name on the chat leaves the bot answering; bot-off or resolved keeps it quiet", () => {
  const held = { status: "open", meta: { assignee: { id: 18, type: "user" }, assignee_type: "User" } };
  assert.equal(botStaysQuiet(held, []), false);                       // Eden holds it, has not replied
  assert.equal(botStaysQuiet(held, ["handover", "handover-service"]), false);
  assert.equal(botStaysQuiet(held, ["bot-off"]), true);               // she replied (or someone set it by hand)
  assert.equal(botStaysQuiet({ status: "open", meta: {} }, ["bot-off"]), true);
  assert.equal(botStaysQuiet({ status: "resolved", meta: {} }, []), true);
  assert.equal(botStaysQuiet({ status: "pending", meta: { assignee: { id: 2, outgoing_url: "x" } } }, []), false);
});
