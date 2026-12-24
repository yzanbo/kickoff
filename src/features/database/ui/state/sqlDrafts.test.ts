import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { readSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "@/features/database/ui/storage";
import { createSqlDrafts } from "./sqlDrafts";

installMemoryStorage();
beforeEach(() => localStorage.clear());

const saved = (surfaceKey: string, tabKey: string) => readSetting(storage.settings.sqlDraft(`${surfaceKey}:${tabKey}`));

/** 手で進める時計と偽のウィンドウで作った書きかけ */
function setup() {
  const clock = createFakeScheduler();
  const win = new EventTarget();
  vi.stubGlobal("window", win);
  return { clock, win, drafts: createSqlDrafts(clock), hide: () => win.dispatchEvent(new Event("pagehide")) };
}

test("type: 打つのが止まって 0.4 秒後に、最後の文だけを保存する（使う部品がなくなっても保存する）", () => {
  const { clock, drafts } = setup();
  drafts.type("side-1", "sql-a", "sel");
  clock.advance(300);
  drafts.type("side-1", "sql-a", "select 1");
  clock.advance(399);
  assert.equal(saved("side-1", "sql-a"), "");
  clock.advance(1);
  assert.equal(saved("side-1", "sql-a"), "select 1");
});

test("read: 保存を待っている文があればそれ、なければ保存した文（作業場所を切り替えると、前の画面が外れる前に読むため）", () => {
  const { clock, drafts } = setup();
  assert.equal(drafts.read("side-1", "sql-a"), "");
  drafts.type("side-1", "sql-a", "select 1");
  assert.equal(drafts.read("side-1", "sql-a"), "select 1");
  clock.advance(400);
  assert.equal(drafts.read("side-1", "sql-a"), "select 1");
  // 全部消した文も「待っている文」（保存した前の文に戻さない）
  drafts.type("side-1", "sql-a", "");
  assert.equal(drafts.read("side-1", "sql-a"), "");
});

test("discard: 待っている文も保存した文も消え、あとから戻らない。ほかのタブ・ほかの置き場所の分は残る", () => {
  const { clock, drafts, hide } = setup();
  drafts.type("side-1", "sql-a", "select 1");
  clock.advance(400);
  drafts.type("side-1", "sql-a", "select 12");
  drafts.type("side-1", "sql-b", "select 2");
  drafts.type("window-1", "sql-a", "select 3");
  drafts.discard("side-1", "sql-a");
  hide();
  clock.advance(1000);
  assert.equal(drafts.read("side-1", "sql-a"), "");
  assert.equal(saved("side-1", "sql-a"), "");
  assert.equal(saved("side-1", "sql-b"), "select 2");
  assert.equal(saved("window-1", "sql-a"), "select 3");
});

test("pagehide: 待っている全部のタブの分を、その場で保存する。待っている文がない間は聞かない", () => {
  const { clock, win, drafts, hide } = setup();
  const add = vi.spyOn(win, "addEventListener");
  const remove = vi.spyOn(win, "removeEventListener");
  drafts.type("side-1", "sql-a", "select 1");
  drafts.type("side-1", "sql-b", "select 2");
  hide();
  assert.equal(saved("side-1", "sql-a"), "select 1");
  assert.equal(saved("side-1", "sql-b"), "select 2");
  assert.equal(clock.pending.timers, 0);
  assert.equal(add.mock.calls.length, 1);
  assert.equal(remove.mock.calls.length, 1);
});
