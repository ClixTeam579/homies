'use client';

import { useFormStatus } from 'react-dom';

/**
 * A submit button that greys out while its form is on its way.
 *
 * Made for the dialer test page, where a second click is a second lead and the
 * phone rings twice. The page itself stays server-rendered; only this button
 * runs in the browser, and without JavaScript it is a plain submit button.
 */
export function PendingButton({ children, busy, className, disabled, name, value, title, form }: {
  children: React.ReactNode; busy: string; className?: string; disabled?: boolean;
  /** Sent with the form when this button is the one pressed (the dialer's per-row Call). */
  name?: string; value?: string; title?: string;
  /**
   * Another form's id, for a button that sits inside one form and submits another (the dialer's
   * per-row "Don't call", 17 Dec). It greys out with the form it sits in, not the one it sends.
   */
  form?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={disabled || pending}
            name={name} value={value} title={title} form={form}
            aria-busy={pending || undefined}>
      {pending ? busy : children}
    </button>
  );
}
