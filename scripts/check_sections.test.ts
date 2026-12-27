// The dashboard shows the dialer and the calls only (25 Nov): dashboard/lib/sections.ts.
//   node --test scripts/check_sections.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOME, hiddenPath } from "../dashboard/lib/sections.ts";

test("the dialer, the chats, the calls, the tenants and settings stay", () => {
  // /tenants since 9 Dec (feature 27), with its "Message" handler under it.
  for (const path of ["/dialer", "/calls", "/calls/0b1f9a52-3c1e-4d2a-9a77-1f2e3d4c5b6a",
                      "/tenants", "/tenants/chat", "/settings", "/chats"]) {
    assert.equal(hiddenPath(path), false, path);
  }
});

test("the sign-in, the reviewers' pages and the API routes are not the menu's business", () => {
  for (const path of ["/login", "/review", "/review/yariv", "/api/voice-chat"]) {
    assert.equal(hiddenPath(path), false, path);
  }
});

test("everything else goes to the dialer, the overview at / included", () => {
  for (const path of ["/", "/tickets", "/debts", "/conversations", "/conversations/+972541234567",
                      "/search", "/sync", "/sync/run", "/dialerx", "/callsy", "/settings2",
                      "/voice", "/dialer/test", "/tenantsx", "/chatsx"]) {
    assert.equal(hiddenPath(path), true, path);
  }
  assert.equal(hiddenPath(HOME), false);
});
