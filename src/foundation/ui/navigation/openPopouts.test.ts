import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { isPopoutOpen, onPopoutClosed } from "./openPopouts";
import { popoutKinds, popoutPath, type PopoutKind } from "./popout";
import { MAIN_WINDOW_ID, windowIdOf } from "./windowId";

const changes: PopoutKind<"changes"> = { kind: "changes", fields: { chatId: "number", projectId: "number", worktree: "string?", noDock: "number?", focus: "string?" }, label: "", Page: () => null };

test("開いている別ウィンドウ: 開くときに渡すのと同じ URL のハッシュで、一覧にあるかを見る（別の行き先・空の一覧は false）", () => {
  useTestContributions([popoutKinds.item(changes)]);
  const routes = new Set([popoutPath({ kind: "changes", chatId: 3, projectId: 1 })]);
  assert.equal(isPopoutOpen(routes, { kind: "changes", chatId: 3, projectId: 1 }), true);
  assert.equal(isPopoutOpen(routes, { kind: "changes", chatId: 4, projectId: 1 }), false);
  assert.equal(isPopoutOpen(new Set(), { kind: "changes", chatId: 3, projectId: 1 }), false);
});

test("ウィンドウの ID: 別ウィンドウは開いたときの URL のハッシュ（メインプロセスの一覧のキーと同じ）、ほかはメインのウィンドウ", () => {
  useTestContributions([popoutKinds.item(changes)]);
  const path = popoutPath({ kind: "changes", chatId: 3, projectId: 1 });
  assert.equal(windowIdOf(path), path);
  assert.equal(windowIdOf("/projects/3"), MAIN_WINDOW_ID);
  assert.equal(windowIdOf(""), MAIN_WINDOW_ID);
});

test("onPopoutClosed: 一覧に出てから消えたときに 1 回だけ呼ぶ（まだ出ていない間・ほかのウィンドウの出入りでは呼ばない）", () => {
  useTestContributions([popoutKinds.item(changes)]);
  let tell: (routes: string[]) => void = () => {};
  vi.stubGlobal("window", { kickoff: { windows: { onPopoutsChanged: (handler: typeof tell) => (tell = handler), listPopouts: () => new Promise(() => {}) } } });
  const route = { kind: "changes", chatId: 3, projectId: 1 } as const;
  const path = popoutPath(route);
  let closed = 0;
  onPopoutClosed(route, () => closed++);
  tell(["/popout/other"]);
  assert.equal(closed, 0);
  tell([path]);
  tell([]);
  tell([path]);
  tell([]);
  assert.equal(closed, 1);
});
