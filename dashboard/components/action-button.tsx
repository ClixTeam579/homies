'use client';

import { useTransition } from 'react';

/**
 * A button that runs one server action by itself, with no form: the action arrives with its
 * arguments already bound on the server (`act.bind(null, phone, ...)`), and the button only
 * says go. Only this button greys out while the action runs.
 *
 * Made for the dialer's per-row "Don't call" and "Allow calls" (17 Dec). Those first sent a
 * form beside the list through form="...", but this React (18.3 canary, Next 14.2) adds the
 * pressed button's value to the form the button sits in, not to the one it sends, so the
 * phone never arrived and every press read "not on the list".
 */
export function ActionButton({ action, children, busy, className, title }: {
  action: () => Promise<void>; children: React.ReactNode; busy: string; className?: string; title?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className={className} title={title} disabled={pending} aria-busy={pending || undefined}
            onClick={() => start(() => action())}>
      {pending ? busy : children}
    </button>
  );
}
