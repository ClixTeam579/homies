# -*- coding: utf-8 -*-
"""Michael is told on every message whether a man or a woman is writing, decided in code (gender v1, 21 Dec 2026).

    python scripts/n8n_sandbox.py --apply --with n8n_whatsapp_gendercode --fresh-memory
                                                              # into the SANDBOX bot copy only
    python scripts/n8n_whatsapp_gendercode.py                 # dry run against live
    python scripts/n8n_whatsapp_gendercode.py --texts DIR     # the would-be prompt, for a Claude-played check
    python scripts/n8n_whatsapp_gendercode.py --dump F        # dry run, plus the would-be live bot in F
    python scripts/n8n_whatsapp_gendercode.py --doc           # write the prompt edit into prompt.md (at the live step)
    python scripts/n8n_whatsapp_gendercode.py --apply --owner-approved   # live, only after the owner approved
    python scripts/n8n_whatsapp_gendercode.py --restore       # put the live snapshot back

WHY. Homies, Yonatan, in the group on 21 Dec (12:52 UTC): "יש פתרון שאפשר לעשות לנושא שמיכאל מדבר בלשון זכר לנקבה
והפוך?". The prompt left it to the model: masculine until it is clear a woman is writing, then feminine to the end.
Read on the 96 real chats since 21 Nov (scratchpad audit, no names printed): three women addressed as men (a woman on
record who wrote only neutral lines and gave no name, "תוכל"/"תכתוב" at the Gnessin 9 gate on 16 Dec; a woman whose
"צריכה" and "חייבת" opened her lines with no "אני"; a woman on record who tapped menu buttons and got "אתה"), and one
man addressed as a woman (he had given a woman's name, then wrote "אני לא בטוח", and Michael stayed feminine). The
owner approved the fix on 21 Dec ("ok lets fix that"): decide it in our code, as the debt calls do (038), and tell
Michael the result on every message, in this order: what the person writes about themselves; else the first name
they give in the chat; else the name on the number's record; a name used for both genders, or none, as now.

WHAT CHANGES.
  Their words so far  (new) GET messages: this phone's last 40, both directions, as `Anything newer?` reads them.
  Gender clues        (new) Code: what the writer says about themselves, and the first names they gave, from this
                      conversation (a quiet of 8 hours ends it). Read on the real chats, 10 Dec's replies to Michael's
                      name question included: a line with a house number is an address ("משה שרת 12" is a street),
                      "שמי ד״ר ..." drops the title, "שלום" and "מיכאל" are never a name, and a man's form opening a
                      line counts only when it is never impersonal and not a question to Michael.
  Name list           (new) GET first_name_gender (038's curated list) for those names, in one call.
  Who is writing?     also reads residents.call_gender (038); runs once, since Name list gives one item per name.
  Add who             a second bracket under every message, after the record's: "[כותבת לך אישה: פנה אליה בלשון
                      נקבה.]", "[כותב לך גבר: פנה אליו בלשון זכר.]" or "[לא ידוע אם כותב לך גבר או אישה.]".
  The prompt          the Hebrew paragraph: the form the bracket gives; unknown stays masculine until it is clear a
                      woman is writing, as before (a rare name the list does not hold is still Michael's to read: on
                      10 Dec he read two real tenants' rightly); and a person who writes about themselves in the other
                      form is followed.
  Memory              one epoch up on live: every buffer holds replies whose gender the model chose by itself.
  The row             the five steps in one row with a sticky note, the first drawn below "A photo to look at?", so
                      the photos are still read before the answer (executionOrder v1 runs a parent's branches top to
                      bottom); "Show typing" stays above them all.
  Not changed: the record's bracket, word for word (role v1); Worth a word?, the outage writer and the payment ack,
  which write to one person in words that fit a man and a woman alike; Send. The phone agents: the incoming line's
  twin is owed (chatbot first).

EVERY LIVE CHANGE HERE SHIPS THROUGH scripts/check_whatsapp_rules.py (its gender v1 cases run both Code nodes).
"""
import copy
import io
import json
import os
import re
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
import n8n_whatsapp_nopromise as NP  # noqa: E402
import n8n_whatsapp_role as ROLE  # noqa: E402
from n8n_whatsapp_ionly import WORKFLOW_ID, once, prompt_of, tools_of, snapshot, restore  # noqa: E402
from n8n_whatsapp_patch import layout_complaints  # noqa: E402

SNAPSHOT = os.path.join(W.ROOT, "local", "n8n-whatsapp-live-before-gendercode.json")
DOC = os.path.join(W.ROOT, "docs", "features", "11-whatsapp-bot", "prompt.md")
KEY_RE = re.compile(r"^=\{\{ \$json\.to \}\}-(\d+)$")
MARK = "gender v1 (21 Dec 2026"
LAST, WHO, ADD = "Still the last word?", "Who is writing?", "Add who"
WORDS, CLUES, NAMES, NOTE = "Their words so far", "Gender clues", "Name list", "Man or woman"
SUPA = "https://nmxlhlmcnnggnnuxyelt.supabase.co/rest/v1/"
SELECT_OLD = "&select=full_name,building,unit,payer_role"
SELECT_NEW = "&select=full_name,building,unit,payer_role,call_gender"

# ---------------------------------------------------------------------------
# The prompt
# ---------------------------------------------------------------------------
HEBREW_OLD = (
    "ועוד דבר אחד, על עברית: מולך בן אדם אחד, אז אתה פונה אליו ביחיד ולא בלשון רבים. כל עוד לא ברור לך מי כותב, "
    "אתה פונה בלשון זכר, כמו שמקובל בעברית: \"תוכל\", \"תרצה\", \"אתה\". ברגע שברור שכותבת לך אישה, למשל כשהיא "
    "כותבת על עצמה \"אני צריכה\", \"אני גרה\", \"אני לא בטוחה\", אתה עובר ללשון נקבה, \"תוכלי\", \"תרצי\", \"את\", "
    "בלי להעיר על זה, ונשאר בה עד סוף השיחה.")
HEBREW_NEW = (
    "ועוד דבר אחד, על עברית: מולך בן אדם אחד, אז אתה פונה אליו ביחיד ולא בלשון רבים, בלשון זכר או נקבה, כמו שכתוב "
    "לך בסוגריים שמצורפים להודעה האחרונה שלו: לאישה \"תוכלי\", \"תרצי\", \"את\", ולגבר \"תוכל\", \"תרצה\", \"אתה\". "
    "כשכתוב שלא ידוע מי כותב, אתה פונה בלשון זכר, כמו שמקובל בעברית, עד שברור לך שכותבת לך אישה. ואם הוא כותב על "
    "עצמו בלשון האחרת, אתה הולך אחריו, בלי להעיר על זה.")
PROMPT_EDITS = ((HEBREW_OLD, HEBREW_NEW),)

# ---------------------------------------------------------------------------
# The code
# ---------------------------------------------------------------------------
GENDER_CLUES = r'''// gender v1 (21 Dec 2026). Homies, Yonatan: "יש פתרון שאפשר לעשות לנושא שמיכאל מדבר בלשון זכר לנקבה והפוך?";
// the owner: "ok lets fix that". The clues to whether a man or a woman is writing, from this conversation's own
// messages (`Their words so far`, newest first; the conversation ends at a gap of 8 hours or more):
//   self   what the writer says about themselves, the latest such words: "אני צריכה", "אני לא בטוח", "אני בעלת
//          הדירה", and a line that opens with a woman's form ("מבקשת את האישור", "בינתיים לא יודעת"). A man's form
//          counts only for forms that are never impersonal and only when it is not a question ("מבקש", "מעוניין";
//          "צריך", "יכול" and "חייב" open impersonal lines and questions to Michael).
//   names  the first names the writer may have given, latest first: after "שמי", "קוראים לי", "השם שלי", "שם:",
//          "אני", and "זה" or "כאן" opening a message; and any line of the answer to Michael's latest name question
//          (a line with a house number in its first three words is an address, not a name).
// `Add who` looks the names up in `Name list` and decides. A clue this cannot read is no clue.
const out = { self: '', names: [], words: [] };
try {
  const norm = (s) => String(s == null ? '' : s).replace(/\u05BE/g, '-').replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '')
    .replace(/[״“”]/g, '"').replace(/[׳‘’`]/g, "'").replace(/[\u200e\u200f\u202a-\u202e]/g, '');
  // A hyphen inside a number joins it ("050-0000000" is one phone number); any other hyphen splits words.
  const toks = (s) => norm(s).replace(/(\d)[-–](?=\d)/g, '$1').replace(/[-–]/g, ' ').split(/\s+/)
    .map(t => t.replace(/^[^\u05D0-\u05EAA-Za-z0-9]+/, '').replace(/[^\u05D0-\u05EAA-Za-z0-9'"]+$/, ''))
    .filter(Boolean);
  const bare = (t) => t.replace(/"/g, '').replace(/'+$/, '');
  const rows = $input.all().map(i => i.json || {})
    .filter(r => (r.direction === 'inbound' || r.direction === 'outbound') && r.created_at && !isNaN(Date.parse(r.created_at)))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const conv = [];
  for (const r of rows) {
    const prev = conv[conv.length - 1];
    if (prev && Date.parse(prev.created_at) - Date.parse(r.created_at) >= 8 * 3600 * 1000) break;
    conv.push(r);
  }
  conv.reverse();

  const SELF = {};
  for (const p of ('צריך/צריכה חייב/חייבת מבקש/מבקשת יכול/יכולה מעוניין/מעוניינת גר/גרה יודע/יודעת בטוח/בטוחה '
      + 'חושב/חושבת מתקשר/מתקשרת שולח/שולחת כותב/כותבת מצרף/מצרפת מודאג/מודאגת מצטער/מצטערת זקוק/זקוקה '
      + 'מבין/מבינה זוכר/זוכרת מגיע/מגיעה נמצא/נמצאת משלם/משלמת מסכים/מסכימה עובד/עובדת חוזר/חוזרת '
      + 'נוסע/נוסעת הולך/הולכת מקבל/מקבלת רשום/רשומה חדש/חדשה נכנס/נכנסת עובר/עוברת יוצא/יוצאת '
      + 'מתגורר/מתגוררת שוכר/שוכרת דייר/דיירת בעל/בעלת מנהל/מנהלת שואל/שואלת מרגיש/מרגישה מחפש/מחפשת '
      + 'ממתין/ממתינה שמח/שמחה מתנצל/מתנצלת פנוי/פנויה אחראי/אחראית מטפל/מטפלת מעריך/מעריכה מוכן/מוכנה '
      + 'עסוק/עסוקה זמין/זמינה מתכוון/מתכוונת מעדיף/מעדיפה מאשר/מאשרת מודיע/מודיעה מעדכן/מעדכנת '
      + 'מזמין/מזמינה מתלונן/מתלוננת אבא/אמא בעלה/אשתו בן/בת').split(' ')) {
    const [m, f] = p.split('/');
    SELF[m] = 'm';
    SELF[f] = 'f';
  }
  // "אני הדייר", "אני הבת של": these take the definite article.
  const NOUN = new Set(['דייר', 'דיירת', 'שוכר', 'שוכרת', 'בעל', 'בעלת', 'מנהל', 'מנהלת', 'אחראי', 'אחראית', 'בן', 'בת']);
  const SKIP = new Set(['לא', 'ממש', 'כבר', 'עדיין', 'עדין', 'גם', 'פשוט', 'רק', 'מאוד', 'מאד', 'באמת', 'עכשיו', 'כן', 'די',
    'קצת', 'נורא', 'בדיוק', 'כרגע', 'היום', 'עוד', 'תמיד', 'לגמרי', 'פה', 'כאן', 'בהחלט', 'אישית', 'בעצמי', 'טיפה',
    'בכלל', 'הכי', 'יותר', 'כמובן', 'אכן', 'שוב', 'בינתיים', 'בכוונה', 'ממילא', 'כנראה', 'אולי']);
  const START = new Set(['צריכה', 'חייבת', 'מבקשת', 'מעוניינת', 'גרה', 'יכולה', 'שולחת', 'מצרפת', 'כותבת', 'מתקשרת',
    'מצטערת', 'בטוחה', 'יודעת', 'זקוקה', 'מחפשת', 'ממתינה', 'שואלת', 'מעריכה', 'מאשרת', 'מודיעה', 'מעדכנת', 'מזמינה',
    'מתלוננת', 'מעדיפה', 'מתכוונת', 'מבקש', 'מעוניין', 'שולח', 'מצרף', 'כותב', 'מתקשר', 'מצטער', 'זקוק', 'מחפש',
    'ממתין', 'שואל', 'מעריך', 'מאשר', 'מודיע', 'מעדכן', 'מזמין', 'מתלונן', 'מעדיף', 'מתכוון']);
  const OPEN = new Set(['היי', 'הי', 'שלום', 'בוקר', 'ערב', 'צהריים', 'טוב', 'טובים', 'אהלן', 'הלו', 'מיכאל', 'תודה',
    'רבה', 'סליחה', 'אז', 'אגב']);
  const ANI = /^ו?(?:כ?ש)?אני$/;
  const selfOf = (t) => {
    if (SELF[t]) return SELF[t];
    if (t.length > 2 && t[0] === 'ה' && NOUN.has(t.slice(1))) return SELF[t.slice(1)];
    return '';
  };
  for (const r of conv) {
    if (r.direction !== 'inbound') continue;
    for (const line of norm(r.body).split(/\r?\n/)) {
      const t = toks(line);
      let i = 0;
      while (i < t.length && OPEN.has(t[i])) i++;
      for (let k = 0; k < 3 && i < t.length && SKIP.has(t[i]); k++) i++;
      if (i < t.length && START.has(t[i]) && (SELF[t[i]] === 'f' || !/\?\s*$/.test(line))) out.self = SELF[t[i]];
      for (let k = 0; k < t.length; k++) {
        if (!ANI.test(t[k])) continue;
        let j = k + 1;
        while (j < t.length && j <= k + 3 && SKIP.has(t[j])) j++;
        if (j < t.length && selfOf(t[j])) out.self = selfOf(t[j]);
      }
    }
  }

  const TITLE = new Set(['עו"ד', 'עוה"ד', 'ד"ר', "דר'", "ד'ר", "פרופ'", 'פרופ', 'פרופסור', 'דוקטור', 'מר', "גב'", 'גברת',
    'הרב', 'הרבנית', 'משפחת', "משפ'", 'דייר', 'דיירת']);
  const MARKS = [['קוראים', 'לי'], ['לי', 'קוראים'], ['השם', 'שלי', 'הוא'], ['השם', 'שלי'], ['שמי', 'הוא'], ['שמי'],
    ['אני'], ['זה'], ['זאת'], ['זו'], ['כאן']];
  const LEAD = new Set(['זה', 'זאת', 'זו', 'כאן']);   // a name after these only when they open the message
  const OTHER = new Set(['בעלי', 'אשתי', 'אמא', 'אמי', 'אבא', 'אבי', 'בני', 'בתי', 'אחי', 'אחותי', 'השכן', 'השכנה',
    'הבעלים', 'בעל', 'בעלת', 'עבור', 'בשביל', 'בשם', 'על']);
  const CUT = /^[ובלמהש]*(?:דירה|דירת|דירתי|קומה|כניסה|בניין|בנין|רחוב|רח'|רח|שדרות|שד'|שכונת|טלפון|טל'|נייד|מייל|אימייל|כתובת|ת"ז|מספר)$/;
  const stopAt = (t) => /\d/.test(t) || t.indexOf('@') !== -1 || CUT.test(t);
  const houseNo = (t) => /\d/.test(t) && t.replace(/\D/g, '').length <= 4;
  const mark = (t) => {
    for (const m of MARKS) if (m.every((w, k) => t[k] === w)) return m.length;
    return 0;
  };
  // The name a stretch of words gives: its first one to three words, after the marker and any title, cut at an
  // address, a phone or an email. A house number within its first three words makes the stretch an address.
  const nameOf = (t) => {
    let i = 0;
    while (i < t.length && TITLE.has(t[i])) i++;
    t = t.slice(i);
    if (!t.length || OTHER.has(t[0]) || (SELF[t[0]] && t[0] !== 'בן' && t[0] !== 'בת') || SKIP.has(t[0])
        || OPEN.has(t[0])) return [];
    const k = t.findIndex(stopAt);
    if (k !== -1 && houseNo(t[k]) && k <= 2) return [];
    return (k === -1 ? t : t.slice(0, k)).slice(0, 3).map(bare).filter(Boolean);
  };
  // "שם: …" and "שם מלא: …" read as "שמי …"; a colon elsewhere only ends a word.
  const segs = (body) => norm(body).replace(/(^|\s)ה?שם(?:\s+ה?מלא)?\s*:/g, '$1שמי ')
    .split(/\r?\n|[,.;\/|()‖]+|\s[-–]\s/).map(toks).filter(s => s.length);
  // Every stretch that gives a name in so many words ("שמי …", "אני …"), and, in the answer to Michael's latest
  // name question (his question, up to his next message), every stretch that could be one: the latest message first,
  // and a message's stretches in their own order. `Add who` takes the first that is a name.
  let q = -1;
  conv.forEach((r, at) => {
    if (r.direction === 'outbound' && /השם שלך|שמך|איך קוראים לך|השם המלא|שם מלא|השמות המלאים/.test(norm(r.body))) q = at;
  });
  let end = q;
  while (q !== -1 && end + 1 < conv.length && conv[end + 1].direction === 'inbound') end++;
  const events = [];
  conv.forEach((r, at) => {
    if (r.direction !== 'inbound') return;
    const answer = q !== -1 && at > q && at <= end;
    let lead = true;
    for (let s of segs(r.body)) {
      let i = 0;
      while (i < s.length && OPEN.has(s[i])) i++;
      s = s.slice(i);
      if (!s.length) continue;
      const n = mark(s);
      const named = n > 0 && (!LEAD.has(s[0]) || lead);
      lead = false;
      if (!named && !answer) continue;
      const w = nameOf(named ? s.slice(n) : s);
      if (w.length) events.push({ at, w });
    }
  });
  events.sort((a, b) => b.at - a.at);
  out.names = events.slice(0, 12).map(e => e.w);
  out.words = [...new Set(out.names.flat())].filter(w => /^[\u05D0-\u05EA']{2,}$/.test(w)).slice(0, 30);
} catch (e) {
  out.self = '';
  out.names = [];
  out.words = [];
}
return [{ json: out }];'''

ADD_WHO_NEW = r'''// Feature 19 (Yariv's section 6): who is writing, from Homies' records, so the bot
// does not ask again for what is known. Passes `Still the last word?` through and adds `who_text`.
// role v1 (10 Dec 2026, the owner: "the bot should have the ability to identify a renter vs an apartment owner"):
// the person's role in OXS (residents.payer_role, OXS's payerType, copied every hour) in the record's words.
// A row with no role, or one OXS never gives, reads as before.
// gender v1 (21 Dec 2026, Homies' Yonatan: "שמיכאל מדבר בלשון זכר לנקבה והפוך"; the owner: "ok lets fix that"):
// a second bracket says whether a man or a woman is writing, decided here, in this order: what they write about
// themselves (`Gender clues`); else the first name they gave in this chat, read as the debt calls read a name
// (038's list, `Name list`, and its rules: a name used for both genders is not guessed from, and then the record
// is not asked either); else the gender on their record (residents.call_gender, 038); else unknown, which the
// prompt answers as before: masculine until it is clear a woman is writing (a rare name our list does not hold, like
// some real tenants' on 10 Dec, is still read by Michael). Nothing here can stop the reply: a part that fails gives
// the unknown bracket.
const base = $('Still the last word?').all();
const rows = $input.all().map(i => i.json).filter(r => r && (r.full_name || r.building));
const first = (s) => String(s || '').trim().split(/\s+/)[0] || '';
const ROLE = { renter: 'רשום כשוכר הדירה', owner: 'רשום כבעל הדירה', manager: 'רשום כמנהל הנכס' };
const role = (r) => ROLE[String(r.payer_role || '')] || '';
let who = '';
if (rows.length === 1) {
  const r = rows[0];
  who = ' [הפונה מזוהה במערכת: ' + first(r.full_name) + ', ' + r.building + ', דירה ' + r.unit
      + (role(r) ? ', ' + role(r) : '') + '.]';
} else if (rows.length > 1) {
  who = ' [הפונה מזוהה במערכת: ' + first(rows[0].full_name) + ', עם כמה דירות: '
      + rows.map(r => r.building + ' דירה ' + r.unit + (role(r) ? ' (' + role(r) + ')' : '')).join('; ') + '.]';
}
let gender = '';
try {
  const clue = $('Gender clues').first().json || {};
  const G = {};
  for (const i of $('Name list').all()) {
    const n = i.json || {};
    if (n.name && /^[mfu]$/.test(n.gender)) G[n.name] = n.gender;
  }
  const g = (w) => G[w] || '';
  const byName = (w) => {
    if (w.length >= 3 && ['בן', 'בר', 'בת', 'אבו', 'אבן', 'בית'].includes(w[0]) && /^[mf]$/.test(g(w[2]))) return g(w[2]);
    if (g(w[0])) return g(w[0]);
    if (w.length >= 2 && /^[mf]$/.test(g(w[1]))) return g(w[1]);
    return '';
  };
  if (clue.self === 'm' || clue.self === 'f') gender = clue.self;
  for (const w of (gender ? [] : (Array.isArray(clue.names) ? clue.names : []))) {
    gender = Array.isArray(w) ? byName(w) : '';
    if (gender) break;
  }
  if (!gender) {
    const rec = [...new Set(rows.map(r => r.call_gender).filter(x => x === 'm' || x === 'f'))];
    if (rec.length === 1) gender = rec[0];
  }
} catch (e) {
  gender = '';
}
who += gender === 'f' ? ' [כותבת לך אישה: פנה אליה בלשון נקבה.]'
  : gender === 'm' ? ' [כותב לך גבר: פנה אליו בלשון זכר.]'
  : ' [לא ידוע אם כותב לך גבר או אישה.]';
return base.map(b => ({ json: { ...b.json, who_text: who } }));'''

# The sandbox keeps no chat log of its own (n8n_sandbox.py): its Chatwoot conversation, which `Anything newer?
# (fetch)` has already read, gives the rows the live query does.
SANDBOX_WORDS = (
    "// Feature 19: the sandbox keeps no chat log of its own; its Chatwoot conversation, which\n"
    "// `Anything newer? (fetch)` has read, is the log. These are the rows the live `messages`\n"
    "// query returns (n8n_whatsapp_gendercode.py): newest first, at most 40, both directions.\n"
    "const payload = $('Anything newer? (fetch)').first().json.payload || [];\n"
    "const rows = payload\n"
    "  .filter(m => (m.message_type === 0 || m.message_type === 1) && !m.private)\n"
    "  .sort((a, b) => b.id - a.id)\n"
    "  .slice(0, 40)\n"
    "  .map(m => ({ json: {\n"
    "    body: m.content || '',\n"
    "    direction: m.message_type === 0 ? 'inbound' : 'outbound',\n"
    "    created_at: new Date((m.created_at || 0) * 1000).toISOString(),\n"
    "  } }));\n"
    "return rows.length ? rows : [{ json: {} }];")

STICKY = (
    "## Man or woman (21 Dec)\n"
    "Michael is told on every message whether a man or a woman is writing, decided here and not by the model "
    "(Homies: he spoke to women as men, and back).\n\n"
    "**Their words so far** reads this conversation; 8 quiet hours end it. **Gender clues** finds what the writer "
    "says about themselves (\"אני צריכה\", \"אני לא בטוח\") and the first names they gave. **Name list** looks the "
    "names up in 038's list. **Who is writing?** adds the record, its gender too. **Add who** decides: their own "
    "words, else the name they gave, else the record, else unknown (masculine until it is clear).\n\n"
    "`scripts/n8n_whatsapp_gendercode.py`")

ROW_Y = -240
POS = {WORDS: [2160, ROW_Y], CLUES: [2400, ROW_Y], NAMES: [2640, ROW_Y], WHO: [2880, ROW_Y], ADD: [3120, ROW_Y]}
NEW_NODES = (WORDS, CLUES, NAMES, NOTE)
CHANGED = sorted([WHO, ADD, "Answer the resident"])


def edit_text(text, edits):
    for old, new in edits:
        text = once(text, old, new)
    return text


def http_get(name, url, cred):
    return {"id": str(uuid.uuid4()), "name": name, "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2,
            "position": list(POS[name]), "onError": "continueRegularOutput", "alwaysOutputData": True,
            "executeOnce": True,
            "parameters": {"method": "GET", "url": url, "authentication": "genericCredentialType",
                           "genericAuthType": "httpHeaderAuth", "options": {"timeout": 5000}},
            "credentials": {"httpHeaderAuth": dict(cred)}}


def gendercode(wf):
    """The workflow (live, or a sandbox copy of it) with the three steps, the record's gender and the bracket,
    laid out in one row, and the prompt's Hebrew paragraph. Not memory."""
    out = copy.deepcopy(wf)
    by = {n["name"]: n for n in out["nodes"]}
    if MARK in by[ADD]["parameters"]["jsCode"]:
        return out
    if by[ADD]["parameters"]["jsCode"] != ROLE.ADD_WHO_NEW:
        sys.exit("REFUSING: Add who is not the code this patch knows (role v1's). Read it first.")
    conns = out["connections"]
    if conns.get(LAST, {}).get("main", [[]])[0].count({"node": WHO, "type": "main", "index": 0}) != 1 \
            or conns.get(WHO) != {"main": [[{"node": ADD, "type": "main", "index": 0}]]}:
        sys.exit("REFUSING: Still the last word? -> Who is writing? -> Add who is not wired as this patch expects.")
    if any(n in by for n in NEW_NODES):
        sys.exit("REFUSING: a node named like a new one is already there.")
    cred = by[WHO]["credentials"]["httpHeaderAuth"]
    who = by[WHO]
    who["parameters"]["url"] = once(who["parameters"]["url"], SELECT_OLD, SELECT_NEW)
    assert who["parameters"]["url"].endswith(SELECT_NEW), "Who is writing?'s select is not where this patch expects it"
    who["executeOnce"] = True
    who["position"] = list(POS[WHO])
    by[ADD]["parameters"]["jsCode"] = ADD_WHO_NEW
    by[ADD]["position"] = list(POS[ADD])
    out["nodes"] += [
        http_get(WORDS, "=" + SUPA + "messages?phone=eq.{{ $('Sort').first().json.to }}&order=created_at.desc"
                        "&limit=40&select=body,direction,created_at", cred),
        {"id": str(uuid.uuid4()), "name": CLUES, "type": "n8n-nodes-base.code", "typeVersion": 2,
         "position": list(POS[CLUES]), "onError": "continueRegularOutput", "alwaysOutputData": True,
         "parameters": {"jsCode": GENDER_CLUES}},
        http_get(NAMES, "=" + SUPA + "first_name_gender?select=name,gender&name=in.{{ encodeURIComponent('(' + "
                        "[].concat($json.words || [], ['-']).map(w => '\"' + w + '\"').join(',') + ')') }}", cred),
        {"id": str(uuid.uuid4()), "name": NOTE, "type": "n8n-nodes-base.stickyNote", "typeVersion": 1,
         "position": [2160, -420], "parameters": {"content": STICKY, "width": 1200, "height": 320}},
    ]
    first = conns[LAST]["main"][0]
    first[first.index({"node": WHO, "type": "main", "index": 0})] = {"node": WORDS, "type": "main", "index": 0}
    conns[WORDS] = {"main": [[{"node": CLUES, "type": "main", "index": 0}]]}
    conns[CLUES] = {"main": [[{"node": NAMES, "type": "main", "index": 0}]]}
    conns[NAMES] = {"main": [[{"node": WHO, "type": "main", "index": 0}]]}
    opts = by["Answer the resident"]["parameters"]["options"]
    opts["systemMessage"] = edit_text(opts["systemMessage"], PROMPT_EDITS)
    return out


def sandbox(bot):
    """For scripts/n8n_sandbox.py --with n8n_whatsapp_gendercode: the same change, on the SANDBOX bot copy, with
    `Their words so far` reading the sandbox's own Chatwoot conversation instead of the live chat log."""
    out = gendercode(bot)
    n = next(x for x in out["nodes"] if x["name"] == WORDS)
    n.update({"type": "n8n-nodes-base.code", "typeVersion": 2, "parameters": {"jsCode": SANDBOX_WORDS}})
    n.pop("credentials", None)
    n.pop("executeOnce", None)
    assert "/rest/v1/messages" not in json.dumps(out["nodes"], ensure_ascii=False), "the sandbox reads the live log"
    return out


def texts(path):
    """The would-be prompt, for a Claude-played check (no OpenRouter)."""
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    os.makedirs(path, exist_ok=True)
    io.open(os.path.join(path, "system.txt"), "w", encoding="utf-8").write(prompt_of(gendercode(live)))
    print("texts    : %s (system.txt)" % path)


def doc():
    """Write PROMPT_EDITS into prompt.md, inside the System prompt section only (at the live step)."""
    raw = io.open(DOC, encoding="utf-8", newline="").read()
    head, sep, fence = raw.partition("## System prompt")
    if not sep:
        sys.exit("REFUSING: no '## System prompt' heading in prompt.md.")
    if HEBREW_NEW in fence:
        print("prompt.md already carries the edit.")
        return
    io.open(DOC, "w", encoding="utf-8", newline="").write(head + sep + edit_text(fence, PROMPT_EDITS))
    print("prompt.md: %d edit written into the System prompt section." % len(PROMPT_EDITS))


def changed_nodes(new, old):
    ob = {n["name"]: n for n in old["nodes"]}
    return sorted(n["name"] for n in new["nodes"] if n["name"] in ob and n != ob[n["name"]])


def wires_ok(new, old):
    """Only the five-step chain is rewired."""
    a, b = copy.deepcopy(old["connections"]), copy.deepcopy(new["connections"])
    for k in (WORDS, CLUES, NAMES):
        b.pop(k, None)
    b[LAST]["main"][0] = [({"node": WHO, "type": "main", "index": 0} if c["node"] == WORDS else c)
                          for c in b[LAST]["main"][0]]
    return a == b


def main():
    if "--restore" in sys.argv:
        return restore(SNAPSHOT)
    if "--texts" in sys.argv:
        return texts(sys.argv[sys.argv.index("--texts") + 1])
    if "--doc" in sys.argv:
        return doc()
    apply = "--apply" in sys.argv
    if apply and "--owner-approved" not in sys.argv:
        sys.exit("REFUSING: this reaches live only after the owner approves the sandbox run (29 Nov: sandbox "
                 "first). Test it with scripts/n8n_sandbox.py --apply --with n8n_whatsapp_gendercode first.")
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    by = {n["name"]: n for n in live["nodes"]}
    key = by["Conversation so far"]["parameters"].get("sessionKey") or ""
    m = KEY_RE.match(key)
    if not m:
        sys.exit("REFUSING: the memory key %r is not the epoch form. Read live first." % key)
    if MARK in by[ADD]["parameters"]["jsCode"]:
        print("Nothing to do. Live already says whether a man or a woman is writing, epoch %s." % m.group(1))
        return
    epoch = int(m.group(1)) + 1
    new_key = "={{ $json.to }}-%d" % epoch

    new = gendercode(live)
    nb = {n["name"]: n for n in new["nodes"]}
    changed = changed_nodes(new, live)
    added = sorted(set(nb) - set(by))
    if changed != CHANGED or added != sorted(NEW_NODES) or len(new["nodes"]) != len(live["nodes"]) + len(NEW_NODES):
        sys.exit("REFUSING: unexpected nodes would change: %s, added %s" % (changed, added))
    if not wires_ok(new, live):
        sys.exit("REFUSING: wires other than the five-step chain would change.")
    worse = sorted(layout_complaints(new["nodes"]) - layout_complaints(live["nodes"]))
    if worse:
        sys.exit("REFUSING:\n  " + "\n  ".join(worse))
    if W.MEMORY_EPOCH != epoch:
        print("note     : n8n_whatsapp.MEMORY_EPOCH is %d; the live step moves it to %d with the new fingerprint."
              % (W.MEMORY_EPOCH, epoch))
        if apply:
            sys.exit("REFUSING: move the repo's epoch first.")
    elif prompt_of(new) != W.system_prompt():
        sys.exit("REFUSING: the would-be prompt is not docs/features/11-whatsapp-bot/prompt.md's. Run --doc first.")
    else:
        W.check_memory_epoch(prompt=prompt_of(new), tools=tools_of(new))
    nb["Conversation so far"]["parameters"]["sessionKey"] = new_key
    print("workflow : %s  (%s, active=%s)" % (live["name"], live["id"], live.get("active")))
    print("prompt   : %s -> %s (%d -> %d characters)" % (W.epoch_hash(prompt_of(live)), W.epoch_hash(prompt_of(new)),
                                                        len(prompt_of(live)), len(prompt_of(new))))
    print("tools    : unchanged (%s)" % W.epoch_hash(tools_of(live)))
    print("added    : %s" % ", ".join(added))
    print("changed  : %s" % ", ".join(changed + ["Conversation so far"]))
    print("wired    : %s -> %s -> %s -> %s -> %s -> %s" % (LAST, WORDS, CLUES, NAMES, WHO, ADD))
    print("memory   : %s -> %s (every buffer starts fresh)" % (key, new_key))
    if "--dump" in sys.argv:
        path = sys.argv[sys.argv.index("--dump") + 1]
        NP.dump(new["nodes"], new["connections"], path)
        print("dumped   : %s (the would-be bot, secret replaced)" % path)
    if not apply:
        print("\nDry run. The live step is --doc, the epoch and pins, then --apply --owner-approved, after the sandbox "
              "run.")
        return
    if snapshot(live, SNAPSHOT):
        print("snapshot : %s" % os.path.relpath(SNAPSHOT, W.ROOT))
    W.api("PUT", "/api/v1/workflows/%s" % live["id"], {
        "name": live["name"], "nodes": new["nodes"], "connections": new["connections"],
        "settings": live.get("settings", {})})
    back = W.api("GET", "/api/v1/workflows/%s" % live["id"])
    bb = {n["name"]: n for n in back["nodes"]}
    print("\nwritten  : %d nodes, active=%s" % (len(back["nodes"]), back.get("active")))
    for node in CHANGED + list(NEW_NODES) + ["Conversation so far"]:
        print("  %s: %s" % (node, "as written" if node in bb and bb[node]["parameters"] == nb[node]["parameters"]
                            else "DIFFERS"))
    print("  wires: %s" % ("as written" if back["connections"] == new["connections"] else "DIFFER"))
    print("Re-run without --apply to confirm it reports nothing to do.")


if __name__ == "__main__":
    main()
