// 13 Dec: every note of a turn reaches Chatwoot (scripts/n8n_whatsapp_everynote.py; the owner: "ok can we fix that").
// Chatwoot conversation 199: Michael called notify_team twice in one reply, and `Let the team know` hands Hand to a
// person only one call a turn, the bank transfer's or else the first, so the camera-charge note never reached anyone.
// `The other notes` gives every other call of the turn, one item each. This runs the Code node exactly as it goes into
// n8n. Made-up tenants only.
//   node --test scripts/check_everynote.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A Windows checkout has CRLF line endings; what goes live is LF.
const CODE = readFileSync(new URL("./n8n_whatsapp_everynote.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

type Item = { json: Record<string, any> };

const SORT = { conv_id: 501, to: "972500000001", in_text: "דירה 6" };
const WHO = [{ json: { full_name: "דייר לדוגמה", building: "רחוב הדוגמה 1, רמת גן", unit: "6", payer_role: "renter" } }];

// n8n's $: the three nodes the code reads. A node that did not run throws, as in n8n.
const run = (steps: any[] | undefined, who: Item[] | null = WHO): Item[] => {
  const nodes: Record<string, Item[]> = {
    "Answer the resident": [{ json: steps === undefined ? { output: "x" } : { output: "x", intermediateSteps: steps } }],
    "Sort": [{ json: SORT }],
  };
  if (who) nodes["Who is writing?"] = who;
  const $ = (name: string) => {
    const items = nodes[name];
    if (!items) throw new Error("Referenced node is unexecuted: " + name);
    return { first: () => items[0], all: () => items };
  };
  return new Function("$", CODE)($);
};

// One agent step, as the agent node returns it.
const call = (tool: string, input: unknown) => ({ action: { tool, toolInput: input, log: "Calling " + tool },
                                                  observation: '[{"results":[{"result":"{\\"ok\\":true}"}]}]' });
const note = (reason: string, department: string, description: string) =>
  call("notify_team", { reason, department, description });

test("conversation 199's turn: the phone number went, the camera charge comes out here", () => {
  const out = run([
    note("other", "service", "הדייר מבקש לעדכן את מספר הטלפון שלו במערכת."),
    note("billing", "collections", "הדייר מדווח שמופיע להם חיוב על מצלמות למרות שהם שוכרים."),
    call("get_payment_link", { said: "אנחנו רוצים לעדכן כרטיס אשראי חדש" }),
  ]);
  assert.deepEqual(out, [{ json: {
    conv_id: 501, phone: "972500000001", reason: "billing", department: "collections",
    description: "הדייר מדווח שמופיע להם חיוב על מצלמות למרות שהם שוכרים.",
    address: "רחוב הדוגמה 1, רמת גן, דירה 6",
  } }]);
});

test("one note, or none, is Let the team know's alone", () => {
  assert.deepEqual(run([note("caller_request", "service", "רוצה לדבר עם בן אדם")]), []);
  assert.deepEqual(run([call("get_balance", {}), call("get_payment_link", {})]), []);
  assert.deepEqual(run([]), []);
  assert.deepEqual(run(undefined), []);
});

test("a bank transfer is the one Let the team know took, so the note before it comes out here", () => {
  const out = run([note("caller_request", "service", "רוצה נציג"), note("bank_transfer", "collections", "פרטי חשבון")]);
  assert.deepEqual(out.map((i) => i.json.reason), ["caller_request"]);
});

test("three notes: the second and the third, in Michael's order", () => {
  const out = run([note("other", "service", "א"), note("billing", "collections", "ב"), note("quote", "management", "ג")]);
  assert.deepEqual(out.map((i) => [i.json.reason, i.json.department, i.json.description]),
                   [["billing", "collections", "ב"], ["quote", "management", "ג"]]);
});

test("the call's input as a JSON string, or inside `input`, reads the same", () => {
  const out = run([note("other", "service", "א"),
                   call("notify_team", JSON.stringify({ reason: "billing", department: "collections", description: "ב" })),
                   call("notify_team", { input: { reason: "move", department: "collections", description: "ג" } })]);
  assert.deepEqual(out.map((i) => [i.json.reason, i.json.description]), [["billing", "ב"], ["move", "ג"]]);
});

test("a call with no reason or words gets 'other' and the tenant's own message, as Let the team know does", () => {
  const out = run([note("other", "service", "א"), call("notify_team", {})]);
  assert.deepEqual([out[0].json.reason, out[0].json.department, out[0].json.description], ["other", "", "דירה 6"]);
});

test("a number we do not know sends no address", () => {
  const out = run([note("other", "service", "א"), note("billing", "collections", "ב")], [{ json: {} }]);
  assert.equal(out[0].json.address, "");
});
