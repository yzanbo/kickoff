import { test } from "vitest";
import assert from "node:assert/strict";
import type { ProviderStatus } from "@shared/ai/types";
import { makeProviderStatus } from "@shared/ai/testing";
import { PROVIDERS } from "@shared/ai/providers";
import { canBrowserLogin, loginNoticeOf } from "./ProviderLoginButton";

const codex = (extra: Partial<ProviderStatus>) => makeProviderStatus("codex", { logged_in: false, capabilities: ["login"], ...extra });

test("canBrowserLogin: ブラウザでログインできる AI が、入っていてログインしていないときだけ出す", () => {
  assert.equal(canBrowserLogin(codex({})), true);
  assert.equal(canBrowserLogin(codex({ logged_in: true })), false);
  assert.equal(canBrowserLogin(codex({ installed: false })), false);
  assert.equal(canBrowserLogin(codex({ implemented: false })), false);
  assert.equal(canBrowserLogin(codex({ capabilities: ["models"] })), false);
});

test("loginNoticeOf: 注意のある AI（Gemini の規約）だけ、読んで進むまで出す", () => {
  assert.equal(loginNoticeOf("gemini", false), PROVIDERS.gemini.loginNotice);
  assert.match(loginNoticeOf("gemini", false)?.text ?? "", /Google の規約で許された形（ACP）で動かします/);
  assert.equal(loginNoticeOf("gemini", false)?.link.url, "https://antigravity.google/terms");
  assert.equal(loginNoticeOf("gemini", true), null);
  assert.equal(loginNoticeOf("codex", false), null);
});
