// The Calls page's summary: the Hebrew sentence, without the model's English check (dashboard/lib/summary.ts).
//   node --test scripts/check_call_summary.test.ts
//
// The two checked summaries are shaped like the two the model really wrote (22 Oct, 14 Dec); the people,
// the building and the amounts are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { callSummary } from "../dashboard/lib/summary.ts";

test("14 Dec's shape: the checklist, the score and the sandbox go, the sentence after 'Looks good.' stays", () => {
  const raw = "ה.\n7. Nothing resolved? Yes, if applicable.\n8. No preamble? Yes.\n9. No bullet points? Yes.\n"
    + "10. No quotation marks? Yes.\n\nConfidence Score: 5/5\n\nMental Sandbox:\n"
    + "*   \"המתקשר רצה לבדוק חוב של 500 ש\"ח בבר כוכבא 23; לא נפתר.\" - This is one sentence and covers all points.\n\n"
    + "Looks good.המתקשר רצה לבדוק חוב של 500 ש\"ח בבר כוכבא 23, אך הדייר טען שהחוב של השוכר; לא נפתר.";
  assert.equal(callSummary(raw),
    "המתקשר רצה לבדוק חוב של 500 ש\"ח בבר כוכבא 23, אך הדייר טען שהחוב של השוכר; לא נפתר.");
});

test("22 Oct's shape: two English sentences in front of the Hebrew one on the last line", () => {
  const raw = "היי, בוקר טוב. מדבר מיכאל מהצוות של הומיז, איך אפשר לעזור?\n3. Same language? Yes.\n"
    + "4. What caller wanted? No info.\n\nConfidence Score: 5/5\n\n"
    + "The transcript only contains the AI's greeting, so no information about the caller's request is available. "
    + "I must state that nothing was resolved.לא ניתן לסכם את השיחה, כי בתמליל יש רק את הפתיחה.";
  assert.equal(callSummary(raw), "לא ניתן לסכם את השיחה, כי בתמליל יש רק את הפתיחה.");
});

test("a summary with no check is shown as it is, English words inside it included", () => {
  const s = "הדייר ביקש לינק לתשלום והוא נשלח בוואטסאפ; נפתחה פנייה HM-2026-0042 על נזילה בחניון.";
  assert.equal(callSummary(s), s);
  assert.equal(callSummary("  " + s + "\n"), s);
  // A numbered line with no "? Yes/No" is not the check.
  assert.equal(callSummary("1. הדייר ביקש לינק."), "1. הדייר ביקש לינק.");
});

test("a checked summary whose last line has no Hebrew sentence is shown whole, not hidden", () => {
  const raw = "3. Same language? Yes.\nConfidence Score: 5/5\nLooks good.";
  assert.equal(callSummary(raw), raw);
});

test("no summary is null", () => {
  assert.equal(callSummary(null), null);
  assert.equal(callSummary(undefined), null);
  assert.equal(callSummary("   "), null);
});
