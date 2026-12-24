import assert from "node:assert/strict";
import { test } from "vitest";
import { nameRoomSteps, tagsRoomNeeded } from "./panelTabModel";

test("nameRoomSteps: 1 行は状態のバッジ・グループと作業場所・残す印・番号の順。2 行は番号だけ（ほかは名前を押さない）", () => {
  assert.deepEqual(nameRoomSteps(false), ["marks-short", "tags-short", "kept-short", "prefix-short"]);
  assert.deepEqual(nameRoomSteps(true), ["prefix-short"]);
});

test("tagsRoomNeeded: バッジが読める幅で省かれているうちは入る。それより細いか、行からはみ出したら、足りない分を足した幅", () => {
  const line = { visible: 120, full: 120 };
  assert.equal(tagsRoomNeeded(line, []), 120);
  assert.equal(tagsRoomNeeded(line, [{ visible: 34, full: 160 }]), 120);
  assert.equal(tagsRoomNeeded(line, [{ visible: 20, full: 20 }]), 120, "短いバッジは、まるごと出ていれば足りている");
  assert.equal(tagsRoomNeeded(line, [{ visible: 10, full: 160 }]), 144);
  assert.equal(tagsRoomNeeded({ visible: 60, full: 95 }, [{ visible: 40, full: 40 }]), 95);
});
