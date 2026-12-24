import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { readSetting } from "@/foundation/ui/storage";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { fakeWindows, reopenPopout } from "@/foundation/ui/testing/fakeWindows";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { openTab, replaceTab, showTab } from "@/features/panel/ui/state/actions";
import { focusedTabOf } from "@/features/panel/ui/state/panelState";
import { panelStateOf, subscribePanels } from "@/features/panel/ui/state/panelStore";
import { storage } from "@/features/panel/ui/storage";
import { testTabKind, useTestPanelStore } from "@/features/panel/ui/testing";
import { startTabWindow, takeReopenedTabs, tabWindowPanel, type TabWindowRoute } from "./tabWindow";

installMemoryStorage();

test("開いているウィンドウがまた開かれたら: 始まりのタブがもうなければ渡されたタブを開き、あれば見せる（どちらも、ほかのタブは残す）", () => {
  useTestPanelStore();
  useTestContributions([
    popoutKinds.item({ kind: "browser", fields: { panel: "string", key: "string", projectId: "number|null", title: "text", url: "text", again: "number?" }, label: "", Page: () => null }),
  ]);
  const route: TabWindowRoute = { kind: "browser", panel: "side:1", key: "browser:1", projectId: 1, title: "始まり", url: "https://example.com/" };
  const panel = tabWindowPanel(route, "win");
  const windows = fakeWindows();
  const other = windows.join();
  const first = (r: TabWindowRoute) => ({ kind: "browser" as const, key: r.key, url: "https://example.com/", title: "始まり" });
  onTestFinished(takeReopenedTabs(route, { surface: "win", first }, windows.join()));
  const shown = () => ({ tabs: panelStateOf(panel).tabs.map((t) => t.key), front: focusedTabOf(panelStateOf(panel))?.key });
  openTab(panel, { kind: "browser", key: "browser:2", url: "https://example.org/", title: "あとから足したタブ" });
  void reopenPopout(other, route);
  assert.deepEqual(shown(), { tabs: ["browser:2", "browser:1"], front: "browser:1" });
  showTab(panel, "browser:2");
  void reopenPopout(other, route);
  assert.deepEqual(shown(), { tabs: ["browser:2", "browser:1"], front: "browser:1" });
});

test("始めたときのタブも覚える: 始まりのタブが、開いたとたんにほかのタブに替わっても、読み込み直したときに元のタブへ戻らない", () => {
  const transfer = { save: (t: { key: string; url: string }) => ({ kind: "browser", key: t.key, url: t.url }), load: () => null, shownAs: "browser" } as const;
  useTestPanelStore({ kinds: [testTabKind("browser", { transfer })] });
  const route: TabWindowRoute = { kind: "browser", panel: "side:1", key: "browser:1", projectId: 1, title: "始まり", url: "https://example.com/" };
  const panel = tabWindowPanel(route, "win");
  const tab = (key: string) => ({ kind: "browser" as const, key, url: "https://example.com/", title: "" });
  onTestFinished(subscribePanels(() => panelStateOf(panel).tabs.some((t) => t.key === "browser:1") && replaceTab(panel, "browser:1", tab("browser:2"))));
  startTabWindow(route, { surface: "win", first: (r) => tab(r.key) });
  assert.deepEqual(readSetting(storage.settings.popoutWindowTabs).map((t) => t.key), ["browser:2"]);
});
