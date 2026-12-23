import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_GROUP_LAYOUT, type ProjectGroupLayout } from "@shared/projects/groups";
import { makeProject, makeProjectGroup } from "@shared/projects/testing";
import { dotBreaks, groupFoldKey, groupToOpen, navSections, openPageIds, sectionFold, type NavSections } from "./navSectionsModel";

const layout: ProjectGroupLayout = { groups: [makeProjectGroup(1), makeProjectGroup(2)], ungrouped_position: null };
const common = makeProject(1, { kind: "common" });
const a = makeProject(11, { group_id: 1, pinned: true });
const b = makeProject(12, { group_id: 1 });
const c = makeProject(31);
const old = makeProject(8, { group_id: 1 });
const isArchived = (id: number) => id === old.id;

/** 見出しのキーと中の ID だけにする */
const shape = (nav: NavSections) => nav.sections.map((s) => [s.head === null ? null : s.head.kind === "group" ? groupFoldKey(s.head.slot) : s.head.kind, s.projects.map((p) => p.id)]);

/** 見出しを絞らない */
const ALL = { hideEmpty: false, selected: [] };

test("navSections: 共通とアーカイブしたものを外して、グループの見出しごとに分ける（空のグループも出す）", () => {
  const nav = navSections([common, a, b, c, old], isArchived, layout, ALL);
  assert.deepEqual(nav.common, [common]);
  assert.deepEqual(nav.archived, [old]);
  assert.deepEqual(shape(nav), [["g1", [11, 12]], ["g2", []], ["none", [31]]]);
});

test("navSections: 検索・絞り込みの間は、中身のない見出しを出さない", () => {
  assert.deepEqual(shape(navSections([common, b], isArchived, layout, { hideEmpty: true, selected: [] })), [["g1", [12]]]);
  // 絞り込みの間は、選んだグループの見出しだけ（中身がなくても出す。落とす先になる）
  assert.deepEqual(shape(navSections([common, b], isArchived, layout, { hideEmpty: false, selected: [1, null] })), [["g1", [12]], ["none", []]]);
});

test("navSections: グループが 1 つもなければ、固定したものがあるときだけ「固定」と「プロジェクト」に分ける", () => {
  assert.deepEqual(shape(navSections([common, a, b, c], isArchived, EMPTY_GROUP_LAYOUT, ALL)), [["pinned", [11]], ["rest", [12, 31]]]);
  assert.deepEqual(shape(navSections([a], isArchived, EMPTY_GROUP_LAYOUT, ALL)), [["pinned", [11]]]);
  assert.deepEqual(shape(navSections([b, c], isArchived, EMPTY_GROUP_LAYOUT, ALL)), [[null, [12, 31]]]);
});

test("sectionFold: グループの見出しだけが閉じられ、No Project Group のキーは none", () => {
  assert.deepEqual(sectionFold({ kind: "group", slot: null }), { kind: "fold", key: "none", defaultOpen: true });
  assert.deepEqual(sectionFold({ kind: "group", slot: layout.groups[1] }), { kind: "fold", key: "g2", defaultOpen: true });
  assert.deepEqual(sectionFold({ kind: "pinned" }), { kind: "always" });
  assert.deepEqual(sectionFold(null), { kind: "always" });
});

test("openPageIds: 閉じたグループの中を除き、描く順に並べる", () => {
  const nav = navSections([common, a, b, c, old], isArchived, layout, ALL);
  assert.deepEqual(openPageIds(nav, () => true), [1, 11, 12, 31, 8]);
  assert.deepEqual(openPageIds(nav, (s) => s.head?.kind !== "group" || s.head.slot?.id !== 1), [1, 31, 8]);
});

test("dotBreaks: グループの境に線を引き、固定の後ろには引かない（空のグループは飛ばす）", () => {
  assert.deepEqual([...dotBreaks(navSections([common, a, b, c, old], isArchived, layout, ALL))], [[11, "PG1"], [31, "No Project Group"], [8, "アーカイブしたプロジェクト"]]);
  // 列の先頭には引かない
  assert.deepEqual([...dotBreaks(navSections([a, b, c], isArchived, layout, ALL))], [[31, "No Project Group"]]);
});

test("dotBreaks: グループが 1 つもなければ、固定したものの後ろだけに引く", () => {
  assert.deepEqual([...dotBreaks(navSections([common, a, b, c, old], isArchived, EMPTY_GROUP_LAYOUT, ALL))], [[12, null]]);
  assert.deepEqual([...dotBreaks(navSections([common, b, c, old], isArchived, EMPTY_GROUP_LAYOUT, ALL))], []);
});

test("groupToOpen: 縦並びで、開いたプロジェクトの入っているグループを開く。共通・しまったもの・一覧が届く前・グループのないときは開かない", () => {
  const at = { stack: true, loaded: true, layout };
  assert.equal(groupToOpen(b, at), "g1");
  assert.equal(groupToOpen(c, at), "none");
  assert.equal(groupToOpen(common, at), null);
  assert.equal(groupToOpen(makeProject(9, { group_id: 1, archived_at: "2026-01-01T00:00:00.000Z" }), at), null);
  assert.equal(groupToOpen(undefined, at), null);
  assert.equal(groupToOpen(b, { ...at, stack: false }), null);
  assert.equal(groupToOpen(b, { ...at, loaded: false }), null);
  assert.equal(groupToOpen(b, { ...at, layout: EMPTY_GROUP_LAYOUT }), null);
});
