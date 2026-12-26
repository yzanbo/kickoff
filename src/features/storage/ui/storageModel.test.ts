import assert from "node:assert/strict";
import { test } from "vitest";
import type { StorageItem, StorageKindSummary } from "@shared/storage/types";
import { itemSizeText, kindNotes, kindSizeText, measuredText, sectionsOf, totalOf } from "./storageModel";

const kind = (over: Partial<StorageKindSummary> = {}): StorageKindSummary => ({ kind: "notes", bytes: 1024, external: [], measuring: false, failed: false, errors: 0, freeable_unknown: false, ...over });
const item = (id: string, group: string | null, size: StorageItem["size"]): StorageItem => ({ source: "s", id, label: id, size, facts: [], group, blocked: null, command: null, select_alone: false });
const GB = 1024 ** 3;

test("合計: 外付けの分は別に数え、まだ測っていない種類があれば途中とする", () => {
  const total = totalOf([kind({ bytes: 3, external: [{ disk: "SSD", bytes: 5 }] }), kind({ bytes: 4, external: [{ disk: "SSD", bytes: 1 }, { disk: "HDD", bytes: 2 }] }), kind({ bytes: null })]);
  assert.deepEqual(total, { bytes: 7, partial: true, external: [{ disk: "SSD", bytes: 6 }, { disk: "HDD", bytes: 2 }] });
});

test("測った時刻: 初めて・測り直し・済んだ", () => {
  const at = (iso: string) => `<${iso}>`;
  const text = (measuring: boolean, measured_at: string | null) => measuredText({ kinds: [kind({ measuring })], measured_at, removal: null, notice: null }, at);
  assert.deepEqual([text(true, null), text(true, "t"), text(false, "t"), text(false, null)], ["計算中…", "再計測中…（前回: <t>）", "<t> に計測", "まだ計測していません"]);
});

test("種類の行: 前の数字のまま測り直している・測れなかった・一部を読めなかった", () => {
  assert.deepEqual([kindSizeText(kind({ bytes: null, measuring: true })), kindSizeText(kind({ bytes: null })), kindSizeText(kind())], ["計算中…", "—", "1.0 KB"]);
  assert.deepEqual(kindNotes(kind({ bytes: null, measuring: true })), []);
  assert.deepEqual(kindNotes(kind({ measuring: true, failed: true, errors: 1 })), ["再計測中"]);
  assert.deepEqual(kindNotes(kind({ failed: true, errors: 1, external: [{ disk: "SSD", bytes: GB }] })), ["ほかに外付け（SSD）に 1.0 GB", "計測できませんでした", "一部を読めませんでした"]);
});

test("一覧の行の大きさ: 消すと空く量を先に出し、使用量と外付けを添える", () => {
  assert.deepEqual(itemSizeText("worktrees", { bytes: 4 * GB, freeable: GB, disk: "SSD" }), { main: "約 1.0 GB", sub: "使用量 4.0 GB・外付け（SSD）" });
  assert.deepEqual([itemSizeText("chats", { bytes: GB, freeable: null, disk: null }).main, itemSizeText("notes", { bytes: GB, freeable: null, disk: null }).main, itemSizeText("notes", null).main], ["約 1.0 GB", "1.0 GB", "—"]);
});

test("見出しごとの分け方: 登録の並びで、空の見出しは出さず、外付けの分は合計に入れない", () => {
  const groups = [{ id: "b", label: "B", select_all: true }, { id: "a", label: "A", select_all: true }, { id: "none", label: "空", select_all: true }];
  const size = (bytes: number, freeable: number | null = null, disk: string | null = null) => ({ bytes, freeable, disk });
  const sections = sectionsOf({ groups, items: [item("1", "a", size(9, 2)), item("2", "a", size(5, null, "SSD")), item("3", "b", null), item("4", null, size(1))] });
  assert.deepEqual(sections.map((s) => [s.group?.label ?? null, s.items.map((i) => i.id), s.bytes]), [["B", ["3"], 0], ["A", ["1", "2"], 2], [null, ["4"], 1]]);
});
