import assert from "node:assert/strict";
import { test } from "vitest";
import { nameRoomSteps, tagsRoomNeeded, tagsRoomSteps } from "./panelTabModel";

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

test("tagsRoomNeeded: バッジが読める幅で省かれているうちは入る。それより細いか、行からはみ出したら、足りない分を足した幅", () => {
  const line = { visible: 120, full: 120 };
  assert.equal(tagsRoomNeeded(line, []), 120);
  assert.equal(tagsRoomNeeded(line, [{ visible: 34, full: 160 }]), 120);
  assert.equal(tagsRoomNeeded(line, [{ visible: 20, full: 20 }]), 120, "短いバッジは、まるごと出ていれば足りている");
  assert.equal(tagsRoomNeeded(line, [{ visible: 10, full: 160 }]), 144);
  assert.equal(tagsRoomNeeded({ visible: 60, full: 95 }, [{ visible: 40, full: 40 }]), 95);
});
