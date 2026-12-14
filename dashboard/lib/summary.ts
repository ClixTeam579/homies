// A call's summary as the Calls page shows it (14 Dec 2026).
//
// The summary is Vapi's: after each call its model writes one or two sentences from our prompt
// (analysisPlan.summaryPlan in scripts/vapi_sync.py), and the end-of-call report stores them in
// interactions.summary. Twice so far (22 Oct and 14 Dec) the model also wrote out, in English, its own
// check of the prompt's rules before the sentence: "7. Nothing resolved? Yes. ... Confidence Score: 5/5
// ... Mental Sandbox: ... Looks good." and only then the Hebrew sentence, on the same last line. Yariv's
// screenshot of the 14 Dec call on the Calls page showed all of it.
//
// So a summary that carries that check is shown as its last line with the English sentences in front of
// it taken off: the Hebrew sentence the model meant. Any other summary is shown as it is, and so is a
// checked one whose last line holds no Hebrew sentence: a page that hid the only text there is would read
// as a call nobody summarised. The stored summary is never changed.
//
// No imports, so scripts/check_call_summary.test.ts runs it under Node.

/** The model's English check of the prompt's rules: its score, its "sandbox", or a numbered "...? Yes" line. */
const SELF_CHECK = /confidence score|mental sandbox|^\s*\d+\.\s[^\n]*\?\s*(?:yes|no)\b/im;

/** One English sentence at the start of a line: no Hebrew letter in it, ending in . ! or ? */
const ENGLISH_SENTENCE = /^[A-Za-z0-9\s,'’"()\-:;/*]+[.!?]+\s*/;

export function callSummary(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (!SELF_CHECK.test(s)) return s;
  let last = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? '';
  for (let m = ENGLISH_SENTENCE.exec(last); m; m = ENGLISH_SENTENCE.exec(last)) {
    last = last.slice(m[0].length);
  }
  last = last.trim();
  return /[א-ת]/.test(last) && last.length >= 10 ? last : s;
}
