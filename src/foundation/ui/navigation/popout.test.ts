import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { fakeWindows, reopenPopout } from "@/foundation/ui/testing/fakeWindows";
import { onPopoutReopened, openPopout, parsePopout, popoutKey, popoutKinds, popoutPath, type PopoutKind, type PopoutRoute } from "./popout";
import { createWindowRequests } from "./windowRequests";

// 項目の読み書きを確かめるための表（本物の表は持ち主の機能の ui/popoutKinds.ts。名前と中身は使わない）
const look = { label: "", Page: () => null };
const note: PopoutKind<"note"> = { kind: "note", fields: { projectId: { kind: "number", param: "project" }, area: "string?", path: "string", chatId: { kind: "number?", param: "chat" } }, ...look };
const changes: PopoutKind<"changes"> = { kind: "changes", fields: { chatId: "number", projectId: "number", worktree: "string?", noDock: "number?", focus: "string?" }, keyIgnores: ["focus"], takesReopened: true, ...look };
const browser: PopoutKind<"browser"> = {
  kind: "browser",
  fields: { panel: "string", key: "string", projectId: "number|null", title: { kind: "text", fallback: "" }, url: "text", again: "number?" },
  ...look,
};
const terminal: PopoutKind<"terminal"> = {
  kind: "terminal",
  fields: { panel: "string", key: "string", projectId: "number", cwd: "text", label: "text", command: "string?", title: "string?", env: "strings?" },
  ...look,
};
const sidebar: PopoutKind<"sidebar"> = { kind: "sidebar", fields: {}, ...look };
const install = () => useTestContributions([note, changes, browser, terminal, sidebar].map((k) => popoutKinds.item(k)));

test("popoutPath: 表の順に param の名前で書き、なくてよい項目は空なら書かない。parsePopout で同じ行き先に戻る", () => {
  install();
  assert.equal(popoutPath({ kind: "note", projectId: 2, path: "a b.md" }), "/popout/note?project=2&path=a+b.md");
  assert.equal(popoutPath({ kind: "note", projectId: 2, path: "a.md", chatId: 5 }), "/popout/note?project=2&path=a.md&chat=5");
  assert.equal(popoutPath({ kind: "sidebar" }), "/popout/sidebar");
  assert.equal(popoutPath({ kind: "browser", panel: "p", key: "k", url: "", title: "", projectId: null }), "/popout/browser?panel=p&key=k&title=&url=");
  for (const route of [{ kind: "note", projectId: 2, path: "a.md", chatId: 5 }, { kind: "sidebar" }, { kind: "terminal", panel: "p", key: "k", projectId: 1, cwd: "", label: "l", env: { A: "1" } }] as const) {
    assert.deepEqual(parsePopout(`#${popoutPath(route)}`), route);
  }
});

test("parsePopout: 要る項目が欠けた・空・1 以上でないなら undefined。number|null はなければ null、text は fallback、strings? は読めなければ付けない", () => {
  install();
  assert.equal(parsePopout("#/projects/1"), undefined);
  assert.equal(parsePopout("#/popout/other"), undefined);
  assert.equal(parsePopout("#/popout/note?project=2&path="), undefined);
  assert.equal(parsePopout("#/popout/note?project=0&path=a.md"), undefined);
  assert.equal(parsePopout("#/popout/browser?panel=p&key=k"), undefined);
  assert.deepEqual(parsePopout("#/popout/browser?panel=p&key=k&url=u"), { kind: "browser", panel: "p", key: "k", url: "u", title: "", projectId: null });
  assert.deepEqual(parsePopout("#/popout/terminal?panel=p&key=k&projectId=1&cwd=c&label=l&env=%5B1%5D"), { kind: "terminal", panel: "p", key: "k", projectId: 1, cwd: "c", label: "l" });
});

test("popoutKey: keyIgnores の項目を外して見分ける", () => {
  install();
  assert.equal(popoutKey({ kind: "changes", chatId: 3, projectId: 1, focus: "a.ts" }), "/popout/changes?chatId=3&projectId=1");
  assert.equal(popoutKey({ kind: "note", projectId: 2, path: "a.md" }), "/popout/note?project=2&path=a.md");
});

type Changes = Extract<PopoutRoute, { kind: "changes" }>;
const changesOf = (chatId: number, focus?: string): Changes => ({ kind: "changes", chatId, projectId: 1, ...(focus ? { focus } : {}) });

// メインプロセスの偽物: open の行き先の別ウィンドウが開いている（見分けが同じものを開くと、前に出して true を返す）
function openWindows(...open: PopoutRoute[]) {
  const listeners = new Set<(routes: string[]) => void>();
  const windows = {
    openPopout: async (_route: string, key: string) => open.some((r) => popoutKey(r) === key),
    listPopouts: async () => open.map(popoutPath),
    onPopoutsChanged: (listener: (routes: string[]) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  vi.stubGlobal("window", { kickoff: { windows } });
  return {
    listeners,
    closeAll: () => {
      open.length = 0;
      for (const listener of listeners) listener([]);
    },
  };
}

test("onPopoutReopened: 同じ行き先でまた開かれたら、ほかのウィンドウからでも、このウィンドウの中からでも、渡された行き先を受ける（ほかの行き先・やめたあとは受けない）", async () => {
  install();
  openWindows(changesOf(3, "はじめ.ts"));
  vi.stubGlobal("location", { hash: `#${popoutPath(changesOf(3, "はじめ.ts"))}` });
  const windows = fakeWindows();
  const other = windows.join();
  const got: (string | undefined)[] = [];
  const stop = onPopoutReopened(changesOf(3), (r) => got.push(r.focus), windows.join());
  onTestFinished(stop);
  void reopenPopout(other, changesOf(4, "ほかの行き先.ts"));
  assert.equal(await reopenPopout(other, changesOf(3, "ほかのウィンドウから.ts")), true);
  assert.equal(await openPopout(changesOf(3, "このウィンドウから.ts"), "変更"), true);
  assert.deepEqual(got, ["ほかのウィンドウから.ts", "このウィンドウから.ts"]);
  stop();
  void reopenPopout(other, changesOf(3, "やめたあと.ts"));
  await openPopout(changesOf(3, "やめたあと.ts"), "変更");
  assert.equal(got.length, 2);
});

test("openPopout: もう開いているウィンドウには、受け取ったと返るまで待つ（読み込み直している間に開いても、受け始めたときに届く）", async () => {
  install();
  const { listeners } = openWindows(changesOf(3, "はじめ.ts"));
  vi.stubGlobal("location", { hash: "#/projects/1" });
  const windows = fakeWindows();
  let opened: boolean | undefined;
  const opening = openPopout(changesOf(3, "移る.ts"), "変更", null, createWindowRequests("popoutReopened", windows.join())).then((ok) => (opened = ok));
  await vi.waitFor(() => assert.equal(listeners.size, 1));
  assert.equal(opened, undefined);
  const got: (string | undefined)[] = [];
  onTestFinished(onPopoutReopened(changesOf(3), (r) => got.push(r.focus), windows.join()));
  await opening;
  assert.deepEqual([opened, got, listeners.size], [true, ["移る.ts"], 0]);
});

test("openPopout: 渡した行き先を受け取る前にそのウィンドウが閉じたら false（移すタブは元の所に残る）", async () => {
  install();
  const { listeners, closeAll } = openWindows(changesOf(3));
  vi.stubGlobal("location", { hash: "#/projects/1" });
  const opening = openPopout(changesOf(3), "変更", null, createWindowRequests("popoutReopened", fakeWindows().join()));
  await vi.waitFor(() => assert.equal(listeners.size, 1));
  closeAll();
  assert.equal(await opening, false);
});

test("openPopout: 新しく開いたとき・渡されたものを受け取らない種類は、返事を待たない。開けなければ false", async () => {
  install();
  const opened: PopoutRoute = { kind: "note", projectId: 2, path: "a.md" };
  openWindows(opened);
  vi.stubGlobal("location", { hash: "#/projects/1" });
  assert.equal(await openPopout(changesOf(3), "変更"), true);
  assert.equal(await openPopout(opened, "ノート"), true);
  vi.stubGlobal("window", { kickoff: { windows: { openPopout: () => Promise.reject(new Error("開けない")) } } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  assert.equal(await openPopout(opened, "ノート"), false);
  vi.stubGlobal("window", {});
  assert.equal(await openPopout(opened, "ノート"), false);
});
