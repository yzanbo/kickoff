import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { test } from "vitest";
import type { ProjectGroupLayout, ProjectSection } from "@shared/projects/groups";
import { projectSections } from "@shared/projects/groups";
import { makeProject, makeProjectGroup } from "@shared/projects/testing";
import { projectDropPlan } from "./projectDropPlan";

const layout: ProjectGroupLayout = { groups: [makeProjectGroup(1), makeProjectGroup(2), makeProjectGroup(3)], ungrouped_position: null };
// PG1: 11（固定）・12（固定）・13・14 / PG2: 21（固定）・22 / PG3: なし / No Project Group: 31
const sections = projectSections(
  [
    makeProject(11, { group_id: 1, pinned: true }),
    makeProject(12, { group_id: 1, pinned: true }),
    makeProject(13, { group_id: 1 }),
    makeProject(14, { group_id: 1 }),
    makeProject(21, { group_id: 2, pinned: true }),
    makeProject(22, { group_id: 2 }),
    makeProject(31),
  ],
  layout,
);
/** hidden = 並びにはあるが、画面に出ていないもの */
const onto = (moving: number, id: number, side: "before" | "after", hidden: number[] = []) => projectDropPlan(sections, moving, { kind: "project", id, side }, (p) => !hidden.includes(p));
const intoSlot = (moving: number, groupId: number | null) => projectDropPlan(sections, moving, { kind: "slot", groupId }, () => true);

test("projectDropPlan: 見出しへ落とすと所属だけを変え、いま入っているグループなら何も変えない", () => {
  assert.deepEqual(intoSlot(13, 3), { kind: "into", groupId: 3 });
  assert.deepEqual(intoSlot(13, null), { kind: "into", groupId: null });
  assert.equal(intoSlot(13, 1), null);
  assert.equal(intoSlot(31, null), null);
});

test("projectDropPlan: 同じグループの中の並べ替え（自分の上・いまの位置の前後は変わらない）", () => {
  assert.deepEqual(onto(13, 14, "after"), { kind: "place", groupId: 1, ids: [11, 12, 14, 13, 21, 22, 31], line: { id: 14, side: "after" } });
  assert.deepEqual(onto(14, 13, "before"), { kind: "place", groupId: 1, ids: [11, 12, 14, 13, 21, 22, 31], line: { id: 13, side: "before" } });
  assert.equal(onto(13, 14, "before"), null);
  assert.equal(onto(14, 13, "after"), null);
  assert.equal(onto(13, 13, "after"), null);
});

test("projectDropPlan: グループの境で隣り合うものは、全体の並びが同じでも所属を変える", () => {
  assert.deepEqual(onto(31, 22, "after"), { kind: "place", groupId: 2, ids: [11, 12, 13, 14, 21, 22, 31], line: { id: 22, side: "after" } });
  assert.deepEqual(onto(22, 31, "before"), { kind: "place", groupId: null, ids: [11, 12, 13, 14, 21, 22, 31], line: { id: 31, side: "before" } });
});

test("projectDropPlan: 固定の境をまたいだら自分の側の端に寄せ、線も寄せた所に出す", () => {
  assert.deepEqual(onto(22, 11, "before"), { kind: "place", groupId: 1, ids: [11, 12, 22, 13, 14, 21, 31], line: { id: 12, side: "after" } });
  assert.deepEqual(onto(21, 14, "after"), { kind: "place", groupId: 1, ids: [11, 12, 21, 13, 14, 22, 31], line: { id: 13, side: "before" } });
  // 固定したもののない所へ固定したものを落とすと、先頭に入る
  assert.deepEqual(onto(21, 31, "after"), { kind: "place", groupId: null, ids: [11, 12, 13, 14, 22, 21, 31], line: { id: 31, side: "before" } });
  // 寄せた結果がいまの位置なら変わらない
  assert.equal(onto(13, 11, "before"), null);
  assert.equal(onto(12, 14, "after"), null);
});

test("projectDropPlan: 寄せた先の隣が隠れていれば、線は乗っている所へ向かって初めに見えているものに出す（入る位置は変えない）", () => {
  assert.deepEqual(onto(22, 11, "before", [12]), { kind: "place", groupId: 1, ids: [11, 12, 22, 13, 14, 21, 31], line: { id: 11, side: "after" } });
  assert.deepEqual(onto(21, 14, "after", [13]), { kind: "place", groupId: 1, ids: [11, 12, 21, 13, 14, 22, 31], line: { id: 14, side: "before" } });
});

// 並べる projectSections と落とす先の projectDropPlan が同じ順位を読んでいることを、全部の固定の組と運び方で、画面に出る並びと突き合わせて見る
test("projectDropPlan: 落とした所にそのまま入れて projectSections で並べ直した並びと同じになり、並びも所属も変わらないときだけ null", () => {
  const two: ProjectGroupLayout = { groups: [makeProjectGroup(1), makeProjectGroup(2)], ungrouped_position: null };
  const groupIds = [1, 1, 1, 2, null];
  const idsOf = (shown: readonly ProjectSection[]) => shown.map((s) => s.projects.map((p) => p.id));
  for (let pins = 0; pins < 2 ** groupIds.length; pins++) {
    const before = projectSections(groupIds.map((group_id, i) => makeProject(i + 1, { group_id, pinned: ((pins >> i) & 1) === 1 })), two);
    const all = before.flatMap((s) => s.projects);
    for (const moving of all) {
      const rest = all.filter((p) => p !== moving);
      for (const over of rest) {
        for (const side of ["before", "after"] as const) {
          const at = rest.indexOf(over) + (side === "after" ? 1 : 0);
          const dropped = [...rest.slice(0, at), { ...moving, group_id: over.group_id }, ...rest.slice(at)];
          const after = idsOf(projectSections(dropped.map((p, i) => ({ ...p, position: i })), two));
          const plan = projectDropPlan(before, moving.id, { kind: "project", id: over.id, side }, () => true);
          const drag = `固定 ${all.filter((p) => p.pinned).map((p) => p.id)}: ${moving.id} を ${over.id} の ${side} へ`;
          assert.deepEqual(
            { drag, plan: plan?.kind === "place" ? { groupId: plan.groupId, ids: plan.ids } : plan },
            { drag, plan: isDeepStrictEqual(after, idsOf(before)) ? null : { groupId: over.group_id, ids: after.flat() } },
          );
        }
      }
    }
  }
});

test("projectDropPlan: 並びにないもの（アーカイブしたもの・消えたもの）は動かさず、落とす先にもならない", () => {
  assert.equal(onto(99, 13, "after"), null);
  assert.equal(onto(13, 99, "after"), null);
});
