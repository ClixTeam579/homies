// Chatwoot inside the dashboard, on the same address (feature 28, 27 Dec 2026).
//   node --test scripts/check_chats.test.ts
//
// Four things can go wrong quietly, and each has its test here:
//   an address Chatwoot asks for is not passed on, and a part of it stays blank;
//   an address of the dashboard's is passed on, or falls outside the login wall;
//   Chatwoot's page loses the line that keeps it live, and new messages stop appearing;
//   the frame is sent to a page it has no business opening.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import config from "../dashboard/next.config.mjs";
import { CHATWOOT, passedOn } from "../dashboard/lib/chatwoot-paths.mjs";
import { ADDED, chatsLink, frameAddress, insideOf, withAdded } from "../dashboard/lib/chats.ts";

// Read out of Chatwoot 4.16.2's own code on 27 Dec, one or two of each kind.
const CHATWOOTS = [
  "/api/v1/accounts/2/conversations", "/api/v1/profile", "/api/v2/accounts/2/reports/summary",
  "/auth/sign_in", "/auth/validate_token", "/enterprise/api/v1/accounts/2/limits",
  "/rails/active_storage/blobs/proxy/eyJf--0a1b/%D7%A7%D7%91%D7%9C%D7%94.pdf",
  "/vite/assets/dashboard-BB-_dNyf.js", "/audio/dashboard/ding.mp3",
  "/assets/images/dashboard/channels/whatsapp.png", "/dashboard/images/integrations/slack.png",
  "/brand-assets/logo_thumbnail.svg", "/downloads/import-contacts-sample.csv",
  "/resend_confirmation", "/sw.js", "/manifest.json", "/favicon-32x32.png", "/favicon-badge-32x32.png",
  "/apple-icon-180x180.png", "/android-icon-192x192.png", "/ms-icon-144x144.png",
];
const DASHBOARDS = [
  "/", "/login", "/dialer", "/dialer/test", "/calls", "/calls/0b1f9a52-3c1e-4d2a-9a77-1f2e3d4c5b6a",
  "/tenants", "/tenants/chat", "/chats", "/settings", "/review", "/review/yariv", "/api/voice-chat",
  "/tickets", "/conversations", "/search", "/appx", "/authors", "/dashboards", "/api/v1x", "/resend_confirmations",
];

/** The login wall's own pattern, read out of the middleware as it is written there. */
function wall(): RegExp {
  const src = readFileSync(new URL("../dashboard/middleware.ts", import.meta.url), "utf8");
  const m = src.match(/matcher:\s*\[\s*'([^\n]*)',\s*\]/);
  assert.ok(m, "the matcher is one string in dashboard/middleware.ts");
  return new RegExp(`^${m[1].replace(/\\\\/g, "\\")}$`);
}

test("what Chatwoot asks for goes to Chatwoot, and what is the dashboard's does not", () => {
  for (const p of CHATWOOTS) assert.equal(passedOn(p), true, p);
  for (const p of DASHBOARDS) assert.equal(passedOn(p), false, p);
});

test("the dashboard's login wall leaves Chatwoot's addresses alone and keeps its own", () => {
  // Chatwoot has its own sign-in. Behind the dashboard's wall its requests would be answered with the
  // dashboard's login page, and every one of them would ask the dashboard's sign-in server first.
  const w = wall();
  for (const p of [...CHATWOOTS, "/app", "/app/login", "/app/accounts/2/conversations/133"]) {
    assert.equal(w.test(p), false, p);
  }
  for (const p of DASHBOARDS) assert.equal(w.test(p), true, p);
});

test("each address is passed on to the same place at Chatwoot, and to nowhere else", async () => {
  const rules = await config.rewrites();
  assert.ok(rules.length >= 10);
  for (const r of rules) assert.equal(r.destination, CHATWOOT + r.source);
  // Its page is served by app/app, which adds a line to it; a rule here would go around that.
  assert.ok(!rules.some((r: { source: string }) => r.source.startsWith("/app/") || r.source === "/app"));
});

test("Vercel keeps no copy of anything of Chatwoot's but its code files", async () => {
  // The project's default is to keep what the other side allows. A tenant's chat must never be kept there,
  // whatever Chatwoot says about it one day.
  const off = (await config.headers())
    .filter((h: any) => h.headers.some((x: any) => x.key === "x-vercel-enable-rewrite-caching" && x.value === "0"))
    .map((h: any) => h.source);
  const passed = (await config.rewrites()).map((r: { source: string }) => r.source);
  assert.deepEqual(passed.filter((s: string) => !off.includes(s)), ["/vite/:path*"]);
});

test("Chatwoot's own admin console stays at Chatwoot's address", async () => {
  const [r] = await config.redirects();
  assert.equal(r.source, "/super_admin/:path*");
  assert.equal(r.destination, `${CHATWOOT}/super_admin/:path*`);
  assert.equal(r.permanent, false);
});

const PAGE = `<!DOCTYPE html><html><head><title>Chatwoot</title><script>
      window.chatwootConfig = { hostURL: '${CHATWOOT}', isEnterprise: 'true' }
    </script><script src="/vite/assets/dashboard-x.js" type="module"></script></head><body><div id="app"></div></body></html>`;

/** Runs the page's inline scripts the way a browser does, over a stand-in window. */
function run(html: string) {
  const asked: unknown[][] = [];
  const window: any = { fetch: (...a: unknown[]) => { asked.push(a); return "answer"; } };
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function("window", m[1])(window);
  return { window, asked };
}

test("the page's live connection goes straight to Chatwoot, and the rest of its settings stay", () => {
  const html = withAdded(PAGE);
  assert.ok(html.indexOf(ADDED) > html.indexOf("window.chatwootConfig ="), "after Chatwoot's own settings");
  assert.ok(html.indexOf(ADDED) < html.indexOf("</head>"));
  assert.equal(html.replace(`<script>${ADDED}</script>`, ""), PAGE, "and nothing else in the page changes");
  const { window } = run(html);
  assert.deepEqual(window.chatwootConfig, { hostURL: CHATWOOT, isEnterprise: "true", websocketURL: CHATWOOT });
});

test("a page that is not Chatwoot's app passes as it came", () => {
  assert.equal(withAdded("<h1>We are being updated</h1>"), "<h1>We are being updated</h1>");
  // A Chatwoot page with a head and no settings: the added line must not stop it.
  assert.doesNotThrow(() => run(withAdded("<html><head></head><body></body></html>")));
});

test("the download button can read a file: it asks this address, and only for Chatwoot's files", () => {
  const { window, asked } = run(withAdded(PAGE));
  const init = { cache: "no-store" };
  assert.equal(window.fetch(`${CHATWOOT}/rails/active_storage/blobs/redirect/eyJf--0a1b/photo.jpeg`, init), "answer");
  assert.deepEqual(asked.pop(), ["/rails/active_storage/blobs/proxy/eyJf--0a1b/photo.jpeg", init]);
  for (const other of [`${CHATWOOT}/api/v1/profile`, "/api/v1/profile", "https://example.com/rails/active_storage/x",
                       "blob:https://example.com/1", new URL("https://example.com/")]) {
    window.fetch(other);
    assert.deepEqual(asked.pop(), [other, undefined]);
  }
});

test("the frame opens Chatwoot's account pages and nothing else", () => {
  assert.equal(frameAddress("#/accounts/2/conversations/133"), "/app/accounts/2/conversations/133");
  assert.equal(frameAddress("#/accounts/2/conversations/133?messageId=9"), "/app/accounts/2/conversations/133?messageId=9");
  assert.equal(frameAddress("#/accounts/2/settings/teams/list"), "/app/accounts/2/settings/teams/list");
  for (const bad of ["", "#", "#/", "#/login?email=a&sso_auth_token=b", "#//evil.example/accounts/2/x",
                     "#/accounts/2/../../../tenants/chat", "#/accounts/2/%2e%2e/%2E%2e/x", "#javascript:alert(1)",
                     "#/accounts/x/dashboard", "/accounts/2/dashboard", "#/accounts/2/a\\b", null, undefined]) {
    assert.equal(frameAddress(bad), null, String(bad));
  }
});

test("the dashboard's address carries the open chat, there and back", () => {
  assert.equal(insideOf("/app/accounts/2/conversations/133", ""), "#/accounts/2/conversations/133");
  assert.equal(insideOf("/app/accounts/2/conversations/133", "?messageId=9"), "#/accounts/2/conversations/133?messageId=9");
  // Not the sign-in, which would bring the sign-in back after a refresh, and nothing outside the app.
  for (const p of ["/app", "/app/login", "/dialer", "/"]) assert.equal(insideOf(p, ""), null, p);
  const at = insideOf("/app/accounts/2/inbox/3/conversations/9", "");
  assert.equal(frameAddress(at), "/app/accounts/2/inbox/3/conversations/9");
});

test("a chat's page at Chatwoot becomes the same chat inside the dashboard", () => {
  assert.equal(chatsLink(`${CHATWOOT}/app/accounts/2/conversations/133`), "/chats#/accounts/2/conversations/133");
  assert.equal(chatsLink(`${CHATWOOT}/app/accounts/2/contacts/77`), "/chats#/accounts/2/contacts/77");
  assert.equal(chatsLink("https://evil.example/app/accounts/2/contacts/77"), null);
  assert.equal(chatsLink(`${CHATWOOT}/super_admin`), null);
});
