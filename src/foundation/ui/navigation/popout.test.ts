import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { fakeWindows } from "@/foundation/ui/testing/fakeWindows";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { onPopoutReopened, openPopout, parsePopout, popoutKey, popoutKinds, popoutPath, publishFollow, type PopoutKind, type PopoutRoute } from "./popout";
import type { WindowMessageMap } from "./windowBus";

// 項目の読み書きを確かめるための表（本物の表は持ち主の機能の ui/popoutKinds.ts。名前と中身は使わない）
const look = { label: "", Page: () => null };
const note: PopoutKind<"note"> = { kind: "note", fields: { projectId: { kind: "number", param: "project" }, area: "string?", path: "string", chatId: { kind: "number?", param: "chat" } }, ...look };
const changes: PopoutKind<"changes"> = { kind: "changes", fields: { chatId: "number", projectId: "number", worktree: "string?", noDock: "number?", focus: "string?" }, keyIgnores: ["focus"], ...look };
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

test("onPopoutReopened: 同じ行き先でまた開かれたら、ほかのウィンドウからでも、このウィンドウの中からでも、渡された行き先を受ける（ほかの行き先・やめたあとは受けない）", async () => {
  install();
  vi.stubGlobal("window", { kickoff: { windows: { openPopout: async () => {} } } });
  const windows = fakeWindows();
  const other = windows.join();
  const at = (chatId: number, focus: string): PopoutRoute => ({ kind: "changes", chatId, projectId: 1, focus });
  const got: (string | undefined)[] = [];
  const stop = onPopoutReopened<Extract<PopoutRoute, { kind: "changes" }>>({ kind: "changes", chatId: 3, projectId: 1 }, (r) => got.push(r.focus), windows.join());
  onTestFinished(stop);
  other.post("popoutOpened", { route: at(3, "ほかのウィンドウから.ts") });
  other.post("popoutOpened", { route: at(4, "ほかの行き先.ts") });
  await openPopout(at(3, "このウィンドウから.ts"), "変更");
  assert.deepEqual(got, ["ほかのウィンドウから.ts", "このウィンドウから.ts"]);
  stop();
  other.post("popoutOpened", { route: at(3, "やめたあと.ts") });
  await openPopout(at(3, "やめたあと.ts"), "変更");
  assert.equal(got.length, 2);
});

test("publishFollow: いまの写しを送り、元が変わったらまとめて送り直す。やめたら送らない", () => {
  const clock = createFakeScheduler();
  let value = 1;
  const listeners = new Set<() => void>();
  const change = (next: number) => {
    value = next;
    for (const l of listeners) l();
  };
  const follow = { publish: () => value, watch: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)), begin: () => () => {}, apply: () => {} };
  useTestContributions([popoutKinds.item({ ...sidebar, follow })]);
  const sent: WindowMessageMap["popoutFollow"][] = [];
  const stop = publishFollow("sidebar", (m) => sent.push(m), clock);
  onTestFinished(stop);
  assert.deepEqual(sent, [{ kind: "sidebar", snapshot: 1 }]);
  // 続けて変えても 1 回にまとめる
  change(2);
  change(3);
  assert.equal(sent.length, 1);
  clock.advance(100);
  assert.deepEqual(sent[1], { kind: "sidebar", snapshot: 3 });
  stop();
  change(4);
  clock.advance(100);
  assert.equal(sent.length, 2);
});
