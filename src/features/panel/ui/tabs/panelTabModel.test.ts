import assert from "node:assert/strict";
import { test } from "vitest";
import { nameRoomSteps, roomKeyOf, roomNeeded, tagsRoomNeeded, tagsRoomSteps, type RoomKeyParts } from "./panelTabModel";

test("nameRoomSteps: 1 行はブランチ名・状態のバッジ・グループと作業場所・残す印・番号の順。2 行は番号だけ（ほかは名前を押さない）", () => {
  assert.deepEqual(nameRoomSteps(false, true), ["place-short", "marks-short", "tags-short", "kept-short", "prefix-short"]);
  assert.deepEqual(nameRoomSteps(false, false), ["marks-short", "tags-short", "kept-short", "prefix-short"]);
  assert.deepEqual(nameRoomSteps(true, true), ["prefix-short"]);
});

test("tagsRoomSteps: 下の行はブランチ名 → グループと作業場所の順。状態のバッジも残す印もなければ、グループと作業場所は外さない", () => {
  assert.deepEqual(tagsRoomSteps(true, true), ["place-short", "tags-short"]);
  assert.deepEqual(tagsRoomSteps(false, true), ["tags-short"]);
  assert.deepEqual(tagsRoomSteps(true, false), ["place-short"]);
  assert.deepEqual(tagsRoomSteps(false, false), []);
});

test("roomNeeded: ブランチ名を省く前は文字がまるごと入る幅、バッジを外す前は残したいものが読める幅で見る", () => {
  const at = (steps: Parameters<typeof roomNeeded>[0], level: number) => roomNeeded(steps, level, () => 200, () => 100);
  assert.deepEqual([0, 1].map((level) => at(tagsRoomSteps(true, true), level)), [200, 100]);
  assert.equal(at(tagsRoomSteps(false, true), 0), 100);
  assert.deepEqual([0, 1, 4].map((level) => at(nameRoomSteps(false, true), level)), [200, 100, 100]);
  assert.equal(at(nameRoomSteps(true, true), 0), 100);
});

test("roomKeyOf: 幅が変わる中身のどれが変わっても、名前を変え始めても終えても、測り直す", () => {
  const base: RoomKeyParts = { prefix: "0148", label: "名前", marksKey: "実装中", groupName: "整理", tagKey: "main", lines: true, editing: false };
  const changed: RoomKeyParts[] = [{ ...base, prefix: undefined }, { ...base, label: "別の名前" }, { ...base, marksKey: "仕様レビュー中" }, { ...base, groupName: undefined }, { ...base, tagKey: "WT" }, { ...base, lines: false }, { ...base, editing: true }];
  assert.equal(new Set([base, ...changed].map(roomKeyOf)).size, changed.length + 1);
  assert.equal(roomKeyOf({ ...base }), roomKeyOf(base));
});

test("tagsRoomNeeded: バッジが読める幅で省かれているうちは入る。それより細いか、行からはみ出したら、足りない分を足した幅", () => {
  const line = { visible: 120, full: 120 };
  assert.equal(tagsRoomNeeded(line, []), 120);
  assert.equal(tagsRoomNeeded(line, [{ visible: 34, full: 160 }]), 120);
  assert.equal(tagsRoomNeeded(line, [{ visible: 20, full: 20 }]), 120, "短いバッジは、まるごと出ていれば足りている");
  assert.equal(tagsRoomNeeded(line, [{ visible: 10, full: 160 }]), 144);
  assert.equal(tagsRoomNeeded({ visible: 60, full: 95 }, [{ visible: 40, full: 40 }]), 95);
});
