import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { popoutKinds, popoutPath } from "@/foundation/ui/navigation/popout";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { defineSurface } from "@/features/panel/ui/surface";
import { testTabKind, useTestPanelStore } from "@/features/panel/ui/testing";
import { openTab } from "@/features/panel/ui/state/actions";
import { panelStateOf } from "@/features/panel/ui/state/panelStore";
import { browserTab } from "@/features/panel/ui/tabData";
import { apartFrom, canPopOut, popOutTab } from "./popOutTab";

installMemoryStorage();

const PANEL = "side:1";
const tabKeys = () => panelStateOf(PANEL).tabs.map((t) => t.key);

/** 別ウィンドウで開ける種類のタブを 1 つ開き、そのキーと後始末した記録を返す（別ウィンドウの種類は中身を描かない sidebar を借りる） */
function setup(openPopout: () => Promise<void>) {
  const disposed: string[] = [];
  useTestPanelStore({ kinds: [testTabKind("browser", { popout: () => ({ route: { kind: "sidebar" }, title: "t" }), dispose: (t) => void disposed.push(t.key) })] });
  useTestContributions([popoutKinds.item({ kind: "sidebar", fields: {}, label: "", Page: () => null })]);
  vi.stubGlobal("window", { kickoff: { windows: { openPopout } } });
  const tab = browserTab("https://example.com");
  openTab(PANEL, tab);
  return { key: tab.key, disposed };
}

test("popOutTab: 別ウィンドウが開いてから元のタブを欄から閉じ、後始末はしない（移した先が使う）", async () => {
  let opened: () => void = () => {};
  const { key, disposed } = setup(() => new Promise<void>((resolve) => (opened = resolve)));
  popOutTab(PANEL, key);
  // まだ開いていない
  assert.deepEqual(tabKeys(), [key]);
  opened();
  await vi.waitFor(() => assert.deepEqual(tabKeys(), []));
  assert.deepEqual(disposed, []);
});

test("popOutTab: 別ウィンドウを開けなければ元のタブを閉じない", async () => {
  const { key } = setup(() => Promise.reject(new Error("開けない")));
  popOutTab(PANEL, key);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(tabKeys(), [key]);
});

test("popOutTab: 外に出す先を決めている欄では、種類の別ウィンドウを開かずに、欄の道に渡す（出せないと答えた欄からは出さない）", () => {
  const openPopout = vi.fn(async () => {});
  const ran: string[] = [];
  const surface = defineSurface({
    id: "task",
    label: "",
    accepts: ["browser"],
    closeOnEsc: false,
    whenEmpty: "keep",
    popOut: { can: (panel) => panel === "task:1", run: (tab, panel) => void ran.push(`${panel} ${tab.key}`) },
  });
  useTestPanelStore({ kinds: [testTabKind("browser", { popout: () => ({ route: { kind: "sidebar" }, title: "t" }) })], surfaces: [surface] });
  vi.stubGlobal("window", { kickoff: { windows: { openPopout } } });
  const tab = browserTab("https://example.com");
  for (const panel of ["task:1", "task:2"]) {
    openTab(panel, tab);
    popOutTab(panel, tab.key);
  }
  assert.deepEqual(ran, [`task:1 ${tab.key}`]);
  assert.equal(canPopOut(tab, "task:2"), false);
  assert.equal(openPopout.mock.calls.length, 0);
});

test("apartFrom: 移す先がいまのウィンドウ自身になるときだけ、別のウィンドウにする（その別のウィンドウからは、元の行き先へ移せる）", () => {
  useTestContributions([
    popoutKinds.item({ kind: "browser", fields: { panel: "string", key: "string", projectId: "number|null", title: "text", url: "text", again: "number?" }, label: "", Page: () => null }),
  ]);
  const route = { kind: "browser", panel: "win:win-1-browser:1", key: "browser:1", projectId: 1, title: "", url: "https://example.com/" } as const;
  const here = popoutPath(route);
  const apart = popoutPath(apartFrom(here, route));
  assert.notEqual(apart, here);
  assert.equal(apartFrom(apart, route), route);
  assert.equal(apartFrom(MAIN_WINDOW_ID, route), route);
});
