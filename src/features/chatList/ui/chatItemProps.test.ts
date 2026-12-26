import assert from "node:assert/strict";
import type { KeyboardEvent, MouseEvent } from "react";
import { onTestFinished, test, vi } from "vitest";
import type { ChatTaskProgress } from "@shared/chat/chatProgress";
import { makeChat } from "@shared/chat/testing";
import { setKeysOf } from "@/foundation/ui/commands";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { chatCommands, chatsApi } from "@/features/chat/ui";
import { loadKnownChats } from "@/features/chat/ui/testing";
import { chatItemProps, itemProps, type ChatItemOptions } from "./chatItemProps";
import { selectionSettles } from "./selection/selectionClears";

installMemoryStorage();

/** 呼ばれた操作を順に記録する */
function setup(extra: Partial<ChatItemOptions> = {}) {
  const calls: string[] = [];
  const props = chatItemProps(makeChat(1, { title: "調べもの" }), {
    open: () => calls.push("open"),
    rename: () => calls.push("rename"),
    menu: (at) => calls.push(`menu ${JSON.stringify(at)}`),
    as: { button: true },
    ...extra,
  });
  return { calls, props };
}
const el = (button = false) => ({ closest: (s: string) => (button && s === "button" ? {} : null) });
const click = (button = false) => {
  const e = { target: el(button), defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  return e as unknown as MouseEvent & { defaultPrevented: boolean };
};
const key = (k: string, self = true, mods: { ctrlKey?: boolean } = {}) => {
  const target = {};
  const e = { ...keyInput(k, mods), target, currentTarget: self ? target : {}, preventDefault() { e.defaultPrevented = true; } };
  return e as unknown as KeyboardEvent<HTMLElement> & { defaultPrevented: boolean };
};

test("itemProps: 行・カードそのものがボタンなら、その中を押すと開き、中に置いた別のボタンを押しても開かない", () => {
  const calls: string[] = [];
  const props = itemProps({ open: () => calls.push("open"), rename: () => calls.push("rename") });
  const item = {};
  const press = (button: object) => props.onClick({ target: { closest: () => button }, currentTarget: item } as unknown as MouseEvent);
  press(item);
  assert.deepEqual(calls, ["open"]);
  press({});
  assert.deepEqual(calls, ["open"]);
});

test("itemProps: 行だけは、ダブルクリックでも名前を変え始める", () => {
  const calls: string[] = [];
  const actions = { open: () => calls.push("open"), rename: () => calls.push("rename") };
  assert.equal("onDoubleClick" in itemProps(actions), false);
  itemProps({ ...actions, row: true }).onDoubleClick?.(click());
  assert.deepEqual(calls, ["rename"]);
});

test("chatItemProps: クリックで開き、⌘ / Shift で選んだときと中のボタンを押したときは開かない", () => {
  const { calls, props } = setup({ pick: (e) => (e as unknown as { picked?: boolean }).picked === true });
  props.onClick(click());
  props.onClick(click(true));
  props.onClick(Object.assign(click(), { picked: true }));
  assert.deepEqual(calls, ["open"]);
});

test("chatItemProps: Enter で名前の変更・Space で開く。中の入力欄のキーは見ない", () => {
  const { calls, props } = setup();
  props.onKeyDown(key("Enter"));
  props.onKeyDown(key(" "));
  props.onKeyDown(key("Enter", false));
  assert.deepEqual(calls, ["rename", "open"]);
});

test("chatItemProps: 右クリックは押した位置のメニュー", () => {
  const { calls, props } = setup();
  props.onContextMenu(Object.assign(click(), { clientX: 3, clientY: 4 }));
  assert.deepEqual(calls, [`menu ${JSON.stringify({ x: 3, y: 4 })}`]);
});

test("chatItemProps: ドラッグは渡したときだけ・名前の変更中はしない", () => {
  assert.equal(setup().props.draggable, false);
  assert.equal(setup({ drag: { start: () => {} } }).props.draggable, true);
  assert.equal(setup({ drag: { start: () => {} }, editing: true }).props.draggable, false);
});

test("chatItemProps: リンクの行は押したときの移動を止め、ダブルクリックでも名前を変える。カードはボタンとして読み上げる", () => {
  const link = setup({ as: { link: true } });
  const e = click();
  link.props.onClick(e);
  assert.equal(e.defaultPrevented, true);
  link.props.onDoubleClick?.(click());
  assert.deepEqual(link.calls, ["open", "rename"]);
  assert.equal("role" in link.props, false);
  const card = setup({ as: { button: true, dragHint: "ドラッグでグループへ" } });
  assert.equal(card.props.role, "button");
  assert.equal(card.props["aria-label"], "チャット「調べもの」を開く（ドラッグでグループへ）");
});

test("chatItemProps: 利用者がキーを付けたチャットの操作（名前を変更）は、いま見ているチャットでなく、この行に効かせる（どこでも効くキーとしては走らせない）", () => {
  setKeysOf([{ entry: chatCommands.rename, keys: ["ctrl+F7"] }]);
  onTestFinished(() => setKeysOf([{ entry: chatCommands.rename, keys: null }]));
  const { calls, props } = setup();
  const e = key("F7", true, { ctrlKey: true });
  props.onKeyDown(e);
  assert.deepEqual(calls, ["rename"]);
  assert.equal(e.defaultPrevented, true);
  // 付けていないキーは見ない
  const other = key("F8", true, { ctrlKey: true });
  props.onKeyDown(other);
  assert.equal(other.defaultPrevented, false);
});

test("chatItemProps: アーカイブのキーは、選んでいれば選んだチャット全部（ピントのある行を選んでいなくても）、選んでいなければその行に効かせる", async () => {
  setKeysOf([{ entry: chatCommands.archive, keys: ["ctrl+F6"] }]);
  onTestFinished(() => setKeysOf([{ entry: chatCommands.archive, keys: null }]));
  const chats = [makeChat(1, { title: "調べもの" }), makeChat(2), makeChat(3), makeChat(4, { archived_at: "2026-12-01T00:00:00Z" })];
  await loadKnownChats(chats.slice(0, 3), chats.slice(3));
  // 押して出た確かめの題（どれも、やめる）
  const press = async (selected?: ReadonlySet<number>) => {
    const asked = answerConfirm(null);
    setup({ selected }).props.onKeyDown(key("F6", true, { ctrlKey: true }));
    await vi.waitFor(() => assert.equal(asked.length, 1));
    return asked.map((a) => a.title);
  };
  assert.deepEqual(await press(), ["チャット「調べもの」をアーカイブしますか？"]);
  assert.deepEqual(await press(new Set()), ["チャット「調べもの」をアーカイブしますか？"]);
  assert.deepEqual(await press(new Set([2, 3, 4])), ["2 件のチャットをアーカイブしますか？"]);
});

test("chatItemProps: アーカイブのキーで選んだチャットをしまったら、済んだものだけを選んだものから外す（断られたものは残し、選んでいない行をしまっても外さない）", async () => {
  setKeysOf([{ entry: chatCommands.archive, keys: ["ctrl+F6"] }]);
  onTestFinished(() => setKeysOf([{ entry: chatCommands.archive, keys: null }]));
  await loadKnownChats([makeChat(1), makeChat(2), makeChat(3)], [makeChat(4, { archived_at: "2026-12-01T00:00:00Z" })]);
  const sent: number[] = [];
  const archive = vi.spyOn(chatsApi, "archiveChat").mockImplementation((id) => {
    sent.push(id);
    return id === 2 ? Promise.reject(new Error("作業中です")) : Promise.resolve(makeChat(id));
  });
  onTestFinished(() => archive.mockRestore());
  const settled: (readonly number[])[] = [];
  onTestFinished(selectionSettles.add((ids) => void settled.push(ids)));
  const press = (selected?: ReadonlySet<number>) => {
    answerConfirm(false);
    setup({ selected }).props.onKeyDown(key("F6", true, { ctrlKey: true }));
  };
  press();
  await vi.waitFor(() => assert.deepEqual(sent, [1]));
  press(new Set([2, 3, 4]));
  await vi.waitFor(() => assert.deepEqual(settled, [[3, 4]]));
  assert.deepEqual(sent, [1, 2, 3]);
});

test("chatItemProps: カードの読み上げの名前は、背景に進みを塗っているときだけ後ろに進みを足す（子チャットの代わりなら、そう言う）", () => {
  const nameOf = (progress?: ChatTaskProgress | null) => setup({ as: { button: true, progress } }).props["aria-label"];
  const progress = { checked: 6, total: 9, name: "実装 1 のステップ", worker_chat_id: 1, depth: 0 };
  assert.equal(nameOf(), "チャット「調べもの」を開く");
  assert.equal(nameOf(null), "チャット「調べもの」を開く");
  assert.equal(nameOf(progress), "チャット「調べもの」を開く・実装 1 のステップ 6/9");
  assert.equal(nameOf({ ...progress, depth: 1 }), "チャット「調べもの」を開く・子チャットの作業: 実装 1 のステップ 6/9");
});
