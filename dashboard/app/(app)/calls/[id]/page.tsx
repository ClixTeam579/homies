import { serverClient } from '@/lib/supabase-server';
import { getLocale, translator } from '@/lib/i18n';
import Link from 'next/link';
import { recordingOf } from '@/lib/recording';
import { callSummary } from '@/lib/summary';

/**
 * Split a Vapi transcript into turns.
 *
 * Vapi writes one speaker per line, prefixed `AI:` or `User:`, and wraps
 * nothing — a ninety-second answer is one very long line. Rendering that as a
 * monospace block (which is what this page did until 20 Aug) is technically
 * "viewable" and nobody could actually read it: no speaker separation, no
 * paragraphs, and Hebrew running left-to-right inside a code font.
 *
 * A continuation line — one with no recognised prefix — belongs to the turn
 * above it rather than becoming a turn of its own. That happens whenever the
 * caller's speech contains a newline, and dropping those lines would silently
 * lose words from the record.
 *
 * Consecutive lines from the same speaker are one turn (30 Sep). Vapi writes a
 * turn as several `AI:` lines, one per settled phrase: the opener came out as
 * four ("שלום." / "צהריים טובים" / "מדבר מיכאל מחברת" / "הומיז. איך אפשר
 * לעזור לכם"), one bubble each, which read as a word-by-word transcription.
 */
function turns(raw: string): { who: 'bot' | 'resident'; text: string }[] {
  const out: { who: 'bot' | 'resident'; text: string }[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*(AI|Assistant|Bot|User|Customer|Human)\s*:\s*(.*)$/i.exec(line);
    if (m) {
      const who = /^(ai|assistant|bot)$/i.test(m[1]) ? 'bot' : 'resident';
      const prev = out[out.length - 1];
      if (prev && prev.who === who) {
        if (m[2].trim()) prev.text = prev.text.trim() ? prev.text + ' ' + m[2] : m[2];
      } else {
        out.push({ who, text: m[2] });
      }
    } else if (out.length && line.trim()) {
      out[out.length - 1].text += '\n' + line;
    }
  }
  return out.filter((t) => t.text.trim());
}

function secs(n?: number | null) {
  if (!n) return null;
  return n >= 60 ? `${Math.floor(n / 60)}m ${n % 60}s` : `${n}s`;
}

export default async function Call({ params }: { params: { id: string } }) {
  const t = translator(getLocale());
  // With the tenant the call was about (interactions.resident_id), as on the Calls list (Yariv, 14 Dec).
  const { data: c, error } = await serverClient()
    .from('interactions').select('*,residents(full_name,building,unit)').eq('id', params.id).maybeSingle();

  if (error || !c) return <div className="empty">{error?.message ?? 'Call not found.'}</div>;

  const spoken = c.transcript ? turns(c.transcript) : [];
  const summary = callSummary(c.summary);
  const who = (c as any).residents as { full_name?: string | null; building?: string | null; unit?: string | null } | null;
  // A voice call's recording, fresh from Vapi each time the page opens (lib/recording.ts).
  const rec = c.channel === 'voice' && c.external_call_id ? await recordingOf(c.external_call_id) : null;

  // Compact key/value rows, not the big number cards the overview uses. These
  // are reference details you glance at once — sizing them like headline
  // figures is what pushed the conversation itself below the fold.
  // The third element marks a value in words (a name, an address): shown in the page's own font and
  // direction, not the monospace kept for numbers and codes.
  const facts: [string, any, boolean?][] = [
    ['When', c.started_at?.replace('T', ' ').slice(0, 16)],
    ['Direction', c.direction],
    [t('col.resident'), who?.full_name, true],
    [t('col.building'), who?.building, true],
    [t('col.unit'), who?.unit],
    [t('col.number'), c.caller_phone],
    [t('col.length'), secs(c.duration_seconds)],
    [t('call.turns'), spoken.length || null],
    [t('col.latency'), c.latency_ms ? `${c.latency_ms}ms` : null],
    [t('col.outcome'), c.disposition],
  ];

  return (
    <>
      <div className="pagehead">
        <h1>{t('call.title')}</h1>
        <p>
          <Link href="/calls" className="muted">
            <span className="arr">&larr;</span> {t('call.back')}
          </Link>
        </p>
      </div>

      {/* Conversation first and widest; everything else beside it. Stacks to one
          column under 900px, and the sidebar goes first there so a phone still
          gets the facts before a two-minute transcript. */}
      <div className="callgrid">
        <div>
          <div className="panel">
            <div className="panelhead">
              <span>{t('call.conversation')}</span>
              {/* Said once, because the alternative was printing "Michael" and
                  "Caller" above all 22 bubbles — the same two words repeated
                  down the page, which is noise, not information. */}
              <span className="legend">
                <i className="dot resident" /> Caller
                <i className="dot bot" /> Michael
              </span>
            </div>

            {/* The raw block is kept as the fallback rather than deleted: if
                Vapi changes its prefixes, an unparsed transcript still has to be
                readable, and a page rendering nothing would look like a call
                where nothing was said. */}
            {spoken.length > 1 ? (
              <div className="thread scroll">
                {spoken.map((t, i) => (
                  <div key={i} className={`msg ${t.who}`} dir="auto">{t.text}</div>
                ))}
              </div>
            ) : (
              <div className="transcript" dir="auto">
                {c.transcript ?? <span className="muted">{t('call.noTranscript')}</span>}
              </div>
            )}
          </div>
        </div>

        <aside className="side">
          {rec && (rec.state === 'ready' || c.audio_url) && (
            <div className="panel">
              <div className="panelhead"><span>{t('call.recording')}</span></div>
              <div style={{ padding: 12 }}>
                {rec.state === 'ready' ? (
                  <audio controls preload="metadata" src={rec.url} style={{ width: '100%' }} />
                ) : (
                  <div className="muted" style={{ fontSize: 13 }}>
                    {t(rec.state === 'gone' ? 'call.recordingGone' : 'call.recordingDown')}
                  </div>
                )}
              </div>
            </div>
          )}
          {summary && (
            <div className="panel">
              <div className="panelhead"><span>{t('call.summary')}</span></div>
              <div style={{ padding: '12px 14px', fontSize: 14 }} dir="auto">{summary}</div>
            </div>
          )}


          <div className="panel">
            <div className="panelhead"><span>{t('call.details')}</span></div>
            <div className="rows">
              {facts.filter(([, v]) => v).map(([k, v, words]) => (
                <div className="row" key={k}>
                  <span className="muted">{k}</span>
                  {words ? <span dir="auto">{String(v)}</span> : <span className="mono">{String(v)}</span>}
                </div>
              ))}
            </div>
          </div>

          {/* The tool calls are what the agent actually DID, as opposed to what
              it said it did — the distinction that cost a day of debugging on
              8 Aug. Collapsed, because it is JSON and it is long: the one
              section on this page that is read only when something is wrong. */}
          {Array.isArray(c.tool_calls) && c.tool_calls.length > 0 && (
            <details className="panel">
              <summary className="panelhead">
                <span>{t('call.tools')}</span><span className="mono">{c.tool_calls.length}</span>
              </summary>
              <div className="transcript" style={{ fontSize: 12 }}>
                {JSON.stringify(c.tool_calls, null, 2)}
              </div>
            </details>
          )}

          {c.external_call_id && (
            <div className="muted mono" style={{ fontSize: 11, wordBreak: 'break-all' }}>
              {c.external_call_id}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
