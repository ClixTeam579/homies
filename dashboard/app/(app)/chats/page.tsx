import { getLocale, translator } from '@/lib/i18n';

// Feature 28 (27 Dec 2026): Chatwoot inside the dashboard. The page itself is empty: Chatwoot's frame lives
// in the layout (components/chats.tsx) and lies over the whole column here, so that it stays loaded, and
// keeps ringing, while another page of the dashboard is open.
export default function Chats() {
  return <h1 className="sr-only">{translator(getLocale())('nav.chats')}</h1>;
}
