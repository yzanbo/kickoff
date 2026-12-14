import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { MenubarChat, MenubarSnapshot } from "@shared/notifications/menubar";
import type { MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { menubarActionOf } from "./menubarActions";
import { MENUBAR_STATE_COLORS } from "./menubarColors";
import { menubarCommand } from "./menubarCommand";

/** 隅は既定で列と同じ（失敗は読んだあとの失敗 = 隅に出さない） */
const chat = (id: number, column: MenubarChat["column"], projectId = 1, corner: MenubarChat["corner"] = column === "failed" ? null : column): MenubarChat => ({
  id,
  title: `チャット${id}`,
  task: null,
  projectId,
  column,
  corner,
  activeAt: `2026-12-01T10:${String(id).padStart(2, "0")}:00.000Z`,
});

const snapshot = (chats: MenubarChat[], prefs: Partial<MenubarSnapshot["prefs"]> = {}): MenubarSnapshot => ({
  chats,
  projects: [
    { id: 9, name: "共通のプロジェクト", common: true },
    { id: 1, name: "Kickoff", common: false },
  ],
  prefs: { counts: ["running", "needs_input", "unread"], order: "status", ...prefs },
});

/** メニューを読みやすい形に（行は 名前・右の文・選んだときの動き） */
const outline = (menu: MenubarHelperMenuItem[]) =>
  menu.map((item) => {
    if (item.kind === "separator") return "---";
    if (item.kind === "header") return `# ${item.title}`;
    const action = item.id === null ? null : menubarActionOf({ type: "select", id: item.id });
    return [item.title, item.detail, action, item.shortcut];
  });

test("menubarCommand: 0 でない状態だけ隅に点（左上 = 作業中・右上 = 回答待ち・左下 = 未読。右下は空ける）。色は dark / light の組で渡す", () => {
  const command = menubarCommand({ snapshot: snapshot([chat(1, "running"), chat(2, "needs_input"), chat(3, "unread")]), update: null, dev: false, contributed: [] });
  assert.deepEqual(command.dots, [
    { corner: "topLeft", color: MENUBAR_STATE_COLORS.running },
    { corner: "topRight", color: MENUBAR_STATE_COLORS.needs_input },
    { corner: "bottomLeft", color: MENUBAR_STATE_COLORS.unread },
  ]);
  assert.equal(command.update, false);
  assert.equal(command.tooltip, "Kickoff");
});

test("menubarCommand: 右の数は選んだ状態だけを 作業中・回答待ち・未読 の順に、0 は出さない。開発版は末尾に DEV（ふつうの文字の色）", () => {
  const chats = [chat(1, "needs_input"), chat(2, "unread"), chat(3, "unread"), chat(4, "running")];
  assert.deepEqual(menubarCommand({ snapshot: snapshot(chats), update: null, dev: false, contributed: [] }).title, [
    { text: "1", color: MENUBAR_STATE_COLORS.running },
    { text: "1", color: MENUBAR_STATE_COLORS.needs_input },
    { text: "2", color: MENUBAR_STATE_COLORS.unread },
  ]);
  const onlyWaiting = menubarCommand({ snapshot: snapshot(chats, { counts: ["needs_input"] }), update: null, dev: true, contributed: [] });
  assert.deepEqual(onlyWaiting.title, [
    { text: "1", color: MENUBAR_STATE_COLORS.needs_input },
    { text: "DEV", color: null },
  ]);
  assert.equal(onlyWaiting.tooltip, "Kickoff Dev");
  // アイコンのみ（数を全部外す）でも点は出す
  const iconOnly = menubarCommand({ snapshot: snapshot(chats, { counts: [] }), update: null, dev: false, contributed: [] });
  assert.deepEqual([iconOnly.title, iconOnly.dots.length], [[], 3]);
});

test("menubarCommand: 状態ごとのメニューは 見出し・行（右にプロジェクトの名前）・開く・設定・終了。行を選ぶとそのチャットを開く", () => {
  const command = menubarCommand({ snapshot: snapshot([chat(1, "running"), chat(2, "needs_input", 9)]), update: null, dev: false, contributed: [] });
  assert.deepEqual(outline(command.menu), [
    "# 作業中",
    ["チャット1", "Kickoff", { kind: "openChat", projectId: 1, chatId: 1 }, null],
    "# 回答待ち",
    ["チャット2", "共通", { kind: "openChat", projectId: 9, chatId: 2 }, null],
    "---",
    ["Kickoff を開く", null, { kind: "open" }, null],
    ["新しいチャット（共通）", null, { kind: "newChat", projectId: 9 }, null],
    "---",
    ["設定…", null, { kind: "settings" }, ","],
    ["アップデートを確認…", null, { kind: "checkUpdates" }, null],
    "---",
    ["Kickoff を終了", null, { kind: "quit" }, "q"],
  ]);
  const row = command.menu[3];
  assert.equal(row?.kind === "item" ? row.dot : null, MENUBAR_STATE_COLORS.needs_input);
});

test("menubarCommand: 失敗はメニューの「失敗」の見出しに失敗の色で並べ、隅と右の数は隅の数え方（読んだあとに残った失敗は出さない）", () => {
  const command = menubarCommand({ snapshot: snapshot([chat(1, "failed"), chat(2, "failed", 1, "unread")]), update: null, dev: false, contributed: [] });
  assert.deepEqual(command.dots, [{ corner: "bottomLeft", color: MENUBAR_STATE_COLORS.unread }]);
  assert.deepEqual(command.title, [{ text: "1", color: MENUBAR_STATE_COLORS.unread }]);
  assert.deepEqual(outline(command.menu).slice(0, 3), [
    "# 失敗",
    ["チャット2", "Kickoff", { kind: "openChat", projectId: 1, chatId: 2 }, null],
    ["チャット1", "Kickoff", { kind: "openChat", projectId: 1, chatId: 1 }, null],
  ]);
  const row = command.menu[1];
  assert.equal(row?.kind === "item" ? row.dot : null, MENUBAR_STATE_COLORS.failed);
});

test("menubarCommand: 6 件目からは「ほか N 件…」（状態ごとなら全プロジェクトのボード、プロジェクトごとならそのプロジェクトのボード）", () => {
  const chats = [1, 2, 3, 4, 5, 6, 7].map((id) => chat(id, "unread"));
  const byStatus = outline(menubarCommand({ snapshot: snapshot(chats), update: null, dev: false, contributed: [] }).menu);
  assert.deepEqual(byStatus[6], ["ほか 2 件…", null, { kind: "board", projectId: null }, null]);
  const byProject = outline(menubarCommand({ snapshot: snapshot(chats, { order: "project" }), update: null, dev: false, contributed: [] }).menu);
  assert.equal(byProject[0], "# Kickoff");
  // プロジェクトごとは見出しで分かるので、右にプロジェクトの名前を出さない
  assert.deepEqual(byProject[1], ["チャット7", null, { kind: "openChat", projectId: 1, chatId: 7 }, null]);
  assert.deepEqual(byProject[6], ["ほか 2 件…", null, { kind: "board", projectId: 1 }, null]);
});

test("menubarCommand: 一覧が空・材料が届く前は「待っているチャットはありません」（選べない）。共通のプロジェクトが分からなければ新しいチャットも選べない", () => {
  assert.deepEqual(outline(menubarCommand({ snapshot: snapshot([]), update: null, dev: false, contributed: [] }).menu)[0], ["待っているチャットはありません", null, null, null]);
  const before = menubarCommand({ snapshot: null, update: null, dev: false, contributed: [] });
  assert.deepEqual(outline(before.menu).slice(0, 4), [["待っているチャットはありません", null, null, null], "---", ["Kickoff を開く", null, { kind: "open" }, null], ["新しいチャット（共通）", null, null, null]]);
  assert.deepEqual([before.dots, before.title], [[], []]);
});

test("menubarCommand: 新しい版があれば右下の印・ツールチップ・メニューのいちばん上の行（選ぶとアップデートを確認）", () => {
  const command = menubarCommand({ snapshot: snapshot([]), update: { version: "0.2.0" }, dev: false, contributed: [] });
  assert.equal(command.update, true);
  assert.equal(command.tooltip, "Kickoff（新しいバージョン 0.2.0 があります）");
  assert.deepEqual(outline(command.menu).slice(0, 2), [["新しいバージョン 0.2.0 があります…", null, { kind: "checkUpdates" }, null], "---"]);
  const first = command.menu[0];
  assert.equal(first?.kind === "item" ? first.symbol : null, "arrow.down.circle.fill");
});

/** ほかの機能が足す行（submenu を渡せば入れ子） */
const helperItem = (id: string | null, title: string, submenu: MenubarHelperMenuItem[] | null = null): MenubarHelperMenuItem => ({ kind: "item", id, title, detail: null, dot: null, symbol: null, shortcut: null, submenu });

test("menubarCommand: ほかの機能が足した行がない・空なら、足した行がないときのメニューと同じ", () => {
  const base = menubarCommand({ snapshot: snapshot([chat(1, "running")]), update: { version: "1" }, dev: false, contributed: [] });
  const empty = menubarCommand({ snapshot: snapshot([chat(1, "running")]), update: { version: "1" }, dev: false, contributed: [{ source: "x", items: [] }] });
  assert.deepEqual(empty, base);
  // 行は入れ子なし（null）で送る
  assert.ok(base.menu.every((item) => item.kind !== "item" || item.submenu === null));
});

test("menubarCommand: ほかの機能が足した行は、新しい版の行の下・チャットの一覧の上に機能ごとに区切って並べ、ID は機能の名前で包む（入れ子の中も）", () => {
  const recording = [helperItem("stop", "● 会議の録音中 1:23"), helperItem(null, "共通のノート")];
  const start = [helperItem(null, "会議の録音を始める", [helperItem("place:9", "共通のノート"), { kind: "separator" }, helperItem("place:1", "Kickoff")])];
  const command = menubarCommand({ snapshot: snapshot([chat(1, "running")]), update: { version: "1" }, dev: false, contributed: [{ source: "meetingRecording", items: recording }, { source: "other", items: start }] });
  assert.deepEqual(outline(command.menu).slice(0, 7), [
    ["新しいバージョン 1 があります…", null, { kind: "checkUpdates" }, null],
    "---",
    ["● 会議の録音中 1:23", null, { kind: "contributed", source: "meetingRecording", id: "stop" }, null],
    ["共通のノート", null, null, null],
    "---",
    ["会議の録音を始める", null, null, null],
    "---",
  ]);
  const parent = command.menu[5];
  assert.ok(parent?.kind === "item" && parent.submenu);
  assert.deepEqual(outline(parent.submenu), [
    ["共通のノート", null, { kind: "contributed", source: "other", id: "place:9" }, null],
    "---",
    ["Kickoff", null, { kind: "contributed", source: "other", id: "place:1" }, null],
  ]);
  assert.equal(outline(command.menu)[7], "# 作業中");
});

test("menubarActionOf: 補助コマンドから届いた形が違うもの・知らない動きは null", () => {
  assert.deepEqual(menubarActionOf({ type: "select", id: '{"kind":"settings"}' }), { kind: "settings" });
  assert.equal(menubarActionOf({ type: "select", id: "not json" }), null);
  assert.equal(menubarActionOf({ type: "select", id: '{"kind":"rm"}' }), null);
  assert.equal(menubarActionOf({ type: "select", id: '{"kind":"openChat","projectId":-1,"chatId":2}' }), null);
  assert.equal(menubarActionOf({ type: "other" }), null);
  assert.equal(menubarActionOf(null), null);
  // 足した機能の名前のない行は読まない
  assert.equal(menubarActionOf({ type: "select", id: '{"kind":"contributed","source":"","id":"x"}' }), null);
});

test("指示の形の名前は、補助コマンド（native/kickoff-menubar/main.swift）が読む名前と同じ", () => {
  const swift = readFileSync(path.join(process.cwd(), "native/kickoff-menubar/main.swift"), "utf8");
  const fields = new Set([...swift.matchAll(/^\s*let (\w+): /gm)].map((m) => m[1]));
  // 入れ子のメニューの欄も比べる（ほかの機能が足した行に入れ子を持たせる）
  const command = menubarCommand({ snapshot: snapshot([chat(1, "running")]), update: { version: "1" }, dev: true, contributed: [{ source: "x", items: [helperItem("start", "始める", [helperItem("a", "A")])] }] });
  const keys = new Set<string>();
  const collect = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) keys.add(key), collect(inner);
  };
  collect(command);
  assert.deepEqual([...keys].filter((key) => !fields.has(key)), []);
});
