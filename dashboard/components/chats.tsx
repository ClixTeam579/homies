'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { APP, CHATS, frameAddress, insideOf } from '@/lib/chats';

/**
 * Chatwoot, in a frame that outlives the page it is shown on (feature 28, 27 Dec 2026).
 *
 * It is in the layout, which stays mounted while the pages under it change, so going to the Dialer and back
 * finds the same chat with the same half-written reply. It loads on the first visit to Chats, not before:
 * whoever only works with the Dialer never downloads it. A refresh of a tab that had it open loads it again
 * at the same chat, on whatever page the refresh was, so the sound of a new message goes on working.
 *
 * Both apps are on one address, which is what lets this file talk to the frame at all.
 */

/** This tab's last chat. sessionStorage belongs to one tab and outlives a refresh. */
const KEPT = 'homies-chats';
const kept = () => { try { return sessionStorage.getItem(KEPT); } catch { return null; } };
const keep = (v: string) => { try { sessionStorage.setItem(KEPT, v); } catch { /* private mode */ } };

// Chatwoot puts a red mark on its tab's icon when it rings. In a frame nobody sees that icon, so the mark is
// passed to the menu, which is another component: one value, and whoever reads it.
let marked = false;
const readers = new Set<() => void>();
function setMarked(v: boolean) {
  if (v === marked) return;
  marked = v;
  readers.forEach((f) => f());
}
/** Whether a new message rang and Chats has not been opened since. */
export function useMarked(): boolean {
  return useSyncExternalStore(
    (f) => { readers.add(f); return () => { readers.delete(f); }; }, () => marked, () => false);
}

export function ChatsFrame({ title }: { title: string }) {
  const open = usePathname() === CHATS;
  // The frame's FIRST address. Never set twice: React would send the frame back to it.
  const [src, setSrc] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const shown = useRef(open);
  const mark = useMarked();

  useEffect(() => {
    if (src) return;
    const last = kept();
    if (open) setSrc(frameAddress(location.hash) ?? frameAddress(last) ?? APP);
    else if (last !== null) setSrc(frameAddress(last) ?? APP);
  }, [open, src]);

  /** Puts the open chat in the dashboard's address, so a refresh or a copied link comes back to it. */
  function follow(win: Window) {
    const at = insideOf(win.location.pathname, win.location.search);
    if (at) keep(at);
    if (at && shown.current) {
      // The browser's own replaceState, not Next's version of it: Next would treat this as a move of its own
      // and drop the page change it is in the middle of.
      History.prototype.replaceState.call(history, history.state, '', CHATS + at);
    }
  }

  /** For each page the frame loads: the sign-in is one, the app after it another. */
  function loaded() {
    const win = frame.current?.contentWindow as (Window & typeof globalThis) | null | undefined;
    if (!win) return;
    let doc: Document;
    try {
      if (!win.location.pathname.startsWith(APP)) return;
      doc = win.document;
    } catch { return; }                                     // it went to another site: not ours to touch
    if (kept() === null) keep('');

    // Behind another page of the dashboard, Chatwoot is told what a browser tells a tab behind another tab.
    // It rings for a new message only when it is out of sight, and a hidden frame does not know that it is.
    const away = () => !shown.current || document.hidden;
    Object.defineProperty(doc, 'hidden', { configurable: true, get: away });
    Object.defineProperty(doc, 'visibilityState', {
      configurable: true, get: () => (away() ? 'hidden' : 'visible'),
    });

    // And it may not take the keyboard from the page in front: its reply box asks for it when a chat loads.
    const focus = win.HTMLElement.prototype.focus;
    win.HTMLElement.prototype.focus = function (how) { if (shown.current) focus.call(this, how); };

    // A new message: Chatwoot plays its sound and then marks its icon. Except that 4.16 never loads its
    // default sound, "Ding", so with that one it only marks, at its own address too (found 27 Dec; any other
    // sound picked in the profile plays). So a mark that comes with no sound gets the ding from here.
    let played = false;
    const play = win.HTMLMediaElement.prototype.play;
    win.HTMLMediaElement.prototype.play = function () {
      played = true;
      setTimeout(() => { played = false; }, 0);
      return play.call(this);
    };
    new MutationObserver(() => {
      const now = !!doc.querySelector('link.favicon[href*="badge"]');
      setMarked(now);
      if (now && !played) new Audio('/audio/dashboard/ding.mp3').play().catch(() => { /* no click here yet */ });
    }).observe(doc.head, { subtree: true, attributes: true, attributeFilter: ['href'] });

    // Chatwoot takes its mark off when its tab comes back in sight. Here it may have been in sight all along,
    // with the keyboard on the dashboard's menu, so a click back into the chat takes it off too.
    win.addEventListener('focus', () => {
      if (marked && shown.current) doc.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    });

    for (const name of ['pushState', 'replaceState'] as const) {
      const own = win.history[name];
      win.history[name] = function (this: History, ...a: Parameters<History['pushState']>) {
        own.apply(this, a);
        follow(win);
      };
    }
    win.addEventListener('popstate', () => follow(win));
    follow(win);
    if (shown.current && document.hasFocus()) win.focus();
  }

  // Coming to Chats and leaving it. `inert` keeps the Tab key and screen readers out of a hidden Chatwoot.
  useEffect(() => {
    shown.current = open;
    if (box.current) box.current.inert = !open;
    const win = frame.current?.contentWindow;
    if (!win) return;
    try { win.document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); } catch { return; }
    if (open) { follow(win); win.focus(); } else frame.current?.blur();
  }, [open, src]);

  // The mark on the browser tab's icon, as Chatwoot's own tab has it.
  useEffect(() => {
    if (!mark) return;
    const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'), (l) => [l, l.href] as const);
    icons.forEach(([l]) => { l.href = '/favicon-badge-32x32.png'; });
    return () => icons.forEach(([l, href]) => { l.href = href; });
  }, [mark]);

  if (!src) return null;
  return (
    <div className="chats" data-open={open} ref={box}>
      <iframe ref={frame} src={src} title={title} onLoad={loaded}
              allow="autoplay; clipboard-read; clipboard-write; microphone; fullscreen" />
    </div>
  );
}
