import { test } from "vitest";
import assert from "node:assert/strict";
import { browserTabRecentRef, browserTabsOf, tabAddress, tabTitleOf, type BrowserWindowTabs, type SharedBrowserTab } from "./browserPaletteModel";

const tab = (key: string, url = "https://example.com/", title = ""): SharedBrowserTab => ({ key, url, title });

test("行のアドレスはホストとパス（https:// と最後の / を省く。空のページは空、読めない URL はそのまま）", () => {
  assert.equal(tabAddress("https://example.com/"), "example.com");
  assert.equal(tabAddress("http://localhost:3000/login?next=%2F"), "localhost:3000/login?next=%2F");
  assert.equal(tabAddress("about:blank"), "");
  assert.equal(tabAddress(""), "");
  assert.equal(tabAddress("not a url"), "not a url");
});

test("行の名前は題名、なければホスト、空のページは「新しいタブ」", () => {
  assert.equal(tabTitleOf(tab("browser:1", "https://example.com/a", "例のページ")), "例のページ");
  assert.equal(tabTitleOf(tab("browser:1", "http://localhost:5173/")), "localhost:5173");
  assert.equal(tabTitleOf(tab("browser:1", "about:blank")), "新しいタブ");
});

test("プロジェクトのタブはツールパネルのあとに別ウィンドウ。ほかのプロジェクトの別ウィンドウは入れず、2 か所に見えたタブは先のほうだけ", () => {
  const side = new Map<number, readonly SharedBrowserTab[]>([
    [1, [tab("browser:a"), tab("browser:b")]],
    [2, [tab("browser:z")]],
  ]);
  const windows: BrowserWindowTabs[] = [
    { window: "/popout/browser?x=1", panel: "win:win-1-browser:c", projectId: 1, tabs: [tab("browser:c"), tab("browser:b")] },
    { window: "/popout/browser?x=2", panel: "win:win-2-browser:y", projectId: 2, tabs: [tab("browser:y")] },
  ];
  const placed = browserTabsOf(1, side, windows);
  assert.deepEqual(
    placed.map((p) => [p.tab.key, p.place.kind]),
    [
      ["browser:a", "side"],
      ["browser:b", "side"],
      ["browser:c", "window"],
    ],
  );
  assert.deepEqual(placed[2].place, { kind: "window", window: "/popout/browser?x=1", panel: "win:win-1-browser:c" });
  assert.deepEqual(browserTabsOf(3, side, windows), []);
});

test("最近開いたものの形は、タブのキーとプロジェクト", () => {
  assert.deepEqual(browserTabRecentRef(4, "browser:k"), { kind: "browserTab", id: "browser:k", projectId: 4 });
});
