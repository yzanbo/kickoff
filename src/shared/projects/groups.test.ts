import assert from "node:assert/strict";
import { test } from "vitest";
import { applySlotOrder, type ProjectGroupLayout } from "./groups";
import { makeProjectGroup } from "./testing";

const layout = (ids: number[], ungrouped: number | null = null): ProjectGroupLayout => ({ groups: ids.map((id, i) => makeProjectGroup(id, { position: i + 1 })), ungrouped_position: ungrouped });
const positions = (l: ProjectGroupLayout | null) => l && { groups: l.groups.map((g) => [g.id, g.position]), ungrouped: l.ungrouped_position };

test("applySlotOrder: 送られた順に 1 から番号を振る。No Project Group が最後なら、いつも最後（null）にする", () => {
  assert.deepEqual(positions(applySlotOrder(layout([1, 2, 3]), [3, 1, 2, null])), { groups: [[3, 1], [1, 2], [2, 3]], ungrouped: null });
  assert.deepEqual(positions(applySlotOrder(layout([1, 2, 3]), [3, null, 1, 2])), { groups: [[3, 1], [1, 3], [2, 4]], ungrouped: 2 });
  assert.deepEqual(positions(applySlotOrder(layout([]), [null])), { groups: [], ungrouped: null });
});

test("applySlotOrder: 知らない ID と重なりは捨て、書いていないグループは後ろに続ける（No Project Group が最後ならその手前）", () => {
  assert.deepEqual(positions(applySlotOrder(layout([1, 2, 3]), [2, 9, 2, null])), { groups: [[2, 1], [1, 2], [3, 3]], ungrouped: null });
  assert.deepEqual(positions(applySlotOrder(layout([1, 2, 3]), [null, 2])), { groups: [[2, 2], [1, 3], [3, 4]], ungrouped: 1 });
});

test("applySlotOrder: No Project Group がない・2 つある順は、位置が決まらないので null", () => {
  assert.equal(applySlotOrder(layout([1, 2]), [2, 1]), null);
  assert.equal(applySlotOrder(layout([1, 2]), [null, 2, 1, null]), null);
});
