import assert from "node:assert/strict";
import { test } from "vitest";
import { expiryStateOf, expiryUnits, type ExpiryChat, type ExpiryNotice, type ExpiryUnit } from "./plan";

const TODAY = "2026-12-23";
/** n 日前の昼（この Mac の暦） */
const ago = (n: number): string => new Date(2026, 11, 23 - n, 12).toISOString();
const chat = (id: number, parent: number | null, patch: Partial<ExpiryChat> = {}): ExpiryChat => ({ id, parent_chat_id: parent, active_at: ago(40), archived_at: null, kept_from: null, ...patch });
const unitsOf = (...chats: ExpiryChat[]) => expiryUnits(chats).map((u) => [u.rootId, u.kind, u.memberIds, u.alsoTrashedIds]);
const notice = (basis: string, seen_days: number, seen_on: string | null): ExpiryNotice => ({ basis, seen_days, seen_on });

test("組: アーカイブしていない親は、アーカイブした子から下を別の組にする（親を消すと一緒に消えるものとして持つ）", () => {
  assert.deepEqual(unitsOf(chat(1, null), chat(2, 1), chat(3, 1, { archived_at: ago(35) }), chat(4, 3, { archived_at: ago(35) })), [
    [1, "confirm", [1, 2], [3, 4]],
    [3, "auto", [3, 4], []],
  ]);
});

test("組: 切り離した子の下に、アーカイブしていない孫がいれば確かめる", () => {
  assert.deepEqual(unitsOf(chat(1, null), chat(2, 1, { archived_at: ago(35) }), chat(3, 2)), [
    [1, "confirm", [1], [2, 3]],
    [2, "confirm", [2, 3], []],
  ]);
});

test("組: アーカイブした親は子孫も全部で 1 組。1 つでも一覧に残っていれば確かめる", () => {
  const archived = { archived_at: ago(35) };
  assert.deepEqual(unitsOf(chat(1, null, archived), chat(2, 1, archived), chat(3, 2, archived)), [[1, "auto", [1, 2, 3], []]]);
  assert.deepEqual(unitsOf(chat(1, null, archived), chat(2, 1, archived), chat(3, 2)), [[1, "confirm", [1, 2, 3], []]]);
});

test("数え始める日: 動いた・アーカイブした・残したのうち、組の中でいちばん新しいもの。別の組の子の日は入れない", () => {
  const units = expiryUnits([chat(1, null, { kept_from: ago(33) }), chat(2, 1, { active_at: ago(31) }), chat(3, 1, { archived_at: ago(1) })]);
  assert.deepEqual(units.map((u) => [u.rootId, u.basis]), [[1, ago(31)], [3, ago(1)]]);
});

test("確かめる組: 残り 7 日で一覧に出て、暦どおりに減り、30 日で確認を待つ（何日過ぎていてもすぐ）", () => {
  const state = (days: number) => expiryStateOf({ kind: "confirm", basis: ago(days) }, null, TODAY);
  assert.deepEqual(state(22), { state: "keep" });
  assert.deepEqual(state(23), { state: "listed", daysLeft: 7 });
  assert.deepEqual(state(29), { state: "listed", daysLeft: 1 });
  assert.deepEqual(state(30), { state: "due" });
  assert.deepEqual(state(300), { state: "due" });
});

test("確認なしの組: 何日過ぎていても 7 日から始め、きょうより前に見えていた日だけ減る", () => {
  const basis = ago(100);
  const state = (n: ExpiryNotice | null) => expiryStateOf({ kind: "auto", basis }, n, TODAY);
  assert.deepEqual(state(null), { state: "listed", daysLeft: 7 });
  assert.deepEqual(state(notice(basis, 3, "2026-12-20")), { state: "listed", daysLeft: 4 });
  // 7 日目が見えた日には消さず、次の日に消す
  assert.deepEqual(state(notice(basis, 7, TODAY)), { state: "listed", daysLeft: 1 });
  assert.deepEqual(state(notice(basis, 7, "2026-12-22")), { state: "due" });
  // 数え始めた日時が変わっていれば、前の数えは使わない
  assert.deepEqual(state(notice(ago(101), 7, "2026-12-22")), { state: "listed", daysLeft: 7 });
});

test("確認なしの組: 時計を進めたり戻したりして見えていた日が増えても、暦の 30 日より前には消さない", () => {
  assert.deepEqual(expiryStateOf({ kind: "auto", basis: ago(25) }, notice(ago(25), 20, "2026-12-20"), TODAY), { state: "listed", daysLeft: 5 });
  assert.deepEqual(expiryStateOf({ kind: "auto", basis: ago(-3) }, null, TODAY), { state: "keep" });
});

test("日付を読めない組は消さない", () => {
  for (const kind of ["auto", "confirm"] as const) assert.deepEqual(expiryStateOf({ kind, basis: "こわれた日付" }, null, TODAY), { state: "keep" });
});

/** 親子の形（それぞれの親の番号）× アーカイブしたか × 最後に動いた日が新しいか、の全部 */
function* allFamilies(): Generator<ExpiryChat[]> {
  const shapes: (number | null)[][] = [[null], [null, 1], [null, 1, 1], [null, 1, 2], [null, 1, 2, 1], [null, 1, 2, 3]];
  for (const shape of shapes) {
    for (let bits = 0; bits < 4 ** shape.length; bits++) {
      yield shape.map((parent, i) => {
        const [archived, recent] = [(bits >> (2 * i)) & 1, (bits >> (2 * i + 1)) & 1];
        return chat(i + 1, parent, { active_at: ago(recent ? 2 : 40), archived_at: archived ? ago(35) : null });
      });
    }
  }
}

test("どんな親子でも、確認なしで消えるのは全部アーカイブ済みで 30 日動いていないものだけ。どのチャットも、ちょうど 1 つの組で数える", () => {
  let checked = 0;
  for (const chats of allFamilies()) {
    const byId = new Map(chats.map((c) => [c.id, c]));
    const units = expiryUnits(chats);
    assert.deepEqual(units.flatMap((u) => u.memberIds).sort(), chats.map((c) => c.id));
    for (const unit of units) {
      assert.deepEqual([...unit.memberIds, ...unit.alsoTrashedIds].sort(), descendantIds(chats, unit), "消すと一緒に消えるものを全部持つ");
      const state = expiryStateOf(unit, notice(unit.basis, 7, "2026-12-22"), TODAY);
      if (unit.kind !== "auto" || state.state !== "due") continue;
      checked++;
      for (const id of descendantIds(chats, unit)) {
        assert.notEqual(byId.get(id)!.archived_at, null);
        assert.equal(byId.get(id)!.active_at, ago(40));
      }
    }
  }
  assert.ok(checked > 0);
});

/** root を消すと一緒に消えるチャット（root も。ID の順） */
function descendantIds(chats: readonly ExpiryChat[], { rootId }: ExpiryUnit): number[] {
  const ids = new Set([rootId]);
  // どの形も、親は子より前に並べてある
  for (const c of chats) if (c.parent_chat_id !== null && ids.has(c.parent_chat_id)) ids.add(c.id);
  return [...ids].sort();
}
