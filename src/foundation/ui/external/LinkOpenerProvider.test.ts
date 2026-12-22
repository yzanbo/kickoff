import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { AppSettings } from "@shared/foundation/contract/settings";
import type { OpenTarget } from "@/foundation/ui/navigation/open";
import type { OpenScope } from "@/foundation/ui/navigation/openScope";
import { settingsStore } from "@/foundation/ui/settings/appSettings";
import { linkOpenerFor } from "./LinkOpenerProvider";

/** 設定（リンクを開く場所）と、外部のブラウザで開いた URL・範囲で開いた行き先を並べる */
function setup(link_open_in: "kickoff" | "browser") {
  const external: string[] = [];
  const scoped: OpenTarget[] = [];
  const externalApps = { installedBrowsers: async () => [], defaultBrowserName: async () => null, openBrowser: async (url: string) => void external.push(url) };
  vi.stubGlobal("window", { kickoff: { externalApps } });
  settingsStore.set({ link_open_in, external_browser: "default", trusted_link_domains: [] } as unknown as AppSettings);
  const scope: OpenScope = { label: "範囲", accepts: (target) => target.kind === "browser", open: (target) => void scoped.push(target) };
  return { external, scoped, scope };
}

const plain = { metaKey: false, ctrlKey: false };
const URL = "https://github.com/o/r/pull/1";

test("linkOpenerFor: 設定が Kickoff のブラウザなら、範囲の中のリンクは範囲で開く", async () => {
  const { external, scoped, scope } = setup("kickoff");
  linkOpenerFor(1, scope).open(plain, URL, "app");
  await vi.waitFor(() => assert.equal(scoped.length, 1));
  assert.deepEqual(scoped, [{ kind: "browser", projectId: 1, url: URL }]);
  assert.deepEqual(external, []);
});

test("linkOpenerFor: 設定が外部のブラウザなら、範囲の中でも外部で開き、⌘ を押しながらなら範囲で開く", async () => {
  const { external, scoped, scope } = setup("browser");
  linkOpenerFor(1, scope).open(plain, URL, "app");
  await vi.waitFor(() => assert.equal(external.length, 1));
  assert.deepEqual([external, scoped], [[URL], []]);
  linkOpenerFor(1, scope).open({ metaKey: true, ctrlKey: false }, URL, "app");
  await vi.waitFor(() => assert.equal(scoped.length, 1));
  assert.deepEqual(external, [URL]);
});
