import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import type { DocumentDraft } from "@/foundation/ui/storage";
import { createDraftKeeper, DRAFT_DELAY_MS } from "./draftKeeper";

/** 1 つの控えを共有する置き場（full にすると残せない） */
function box(initial: DocumentDraft | null = null) {
  const clock = createFakeScheduler();
  const state = { draft: initial, full: false, writes: 0 };
  const open = () =>
    createDraftKeeper({
      read: () => state.draft,
      write: (d) => {
        state.writes++;
        if (d && state.full) return false;
        state.draft = d;
        return true;
      },
      timer: clock.timer,
    });
  return { state, open, wait: () => clock.advance(DRAFT_DELAY_MS) };
}
const d = (text: string, hash = "h1"): DocumentDraft => ({ text, hash });

test("changed: 待ってから 1 回だけ書く。flush は待たずに書き、書くものがなければ何も書かない", () => {
  const b = box();
  const k = b.open();
  k.changed(d("a"));
  k.changed(d("ab"));
  assert.equal(b.state.draft, null);
  b.wait();
  assert.deepEqual(b.state.draft, d("ab"));
  assert.equal(b.state.writes, 1);
  assert.equal(k.flush(), true);
  assert.equal(b.state.writes, 1);
  k.changed(d("abc"));
  k.flush();
  b.wait();
  assert.deepEqual(b.state.draft, d("abc"));
  assert.equal(b.state.writes, 2);
});

test("2 か所で戻して片方で続きを書いたら、もう片方を閉じる・保存する・捨てるのどれでも、続きの控えは残る", () => {
  for (const leave of ["flush", "clear"] as const) {
    const b = box(d("書きかけ"));
    const [one, two] = [b.open(), b.open()];
    one.load();
    two.load();
    two.changed(d("書きかけの続き"));
    b.wait();
    one[leave]();
    assert.deepEqual(b.state.draft, d("書きかけの続き"), leave);
    // 書いた側は消せる
    two.clear();
    assert.equal(b.state.draft, null);
  }
});

test("何も書いていない側を閉じても・捨てても、ほかの所で書いた控えは消えない", () => {
  const b = box();
  const [idle, writer] = [b.open(), b.open()];
  idle.load();
  writer.load();
  writer.changed(d("a"));
  b.wait();
  idle.flush();
  idle.clear();
  assert.deepEqual(b.state.draft, d("a"));
});

test("両方で書いたら、あとに書いたほうを残す。先に書いた側は消せない", () => {
  const b = box();
  const [one, two] = [b.open(), b.open()];
  one.changed(d("先"));
  b.wait();
  two.changed(d("後"));
  b.wait();
  one.clear();
  assert.deepEqual(b.state.draft, d("後"));
});

test("保存したものと同じに戻したら控えを消す。待っている入力は clear で捨てる", () => {
  const b = box();
  const k = b.open();
  k.changed(d("a"));
  b.wait();
  k.changed(null);
  b.wait();
  assert.equal(b.state.draft, null);
  k.changed(d("b"));
  k.clear();
  b.wait();
  assert.equal(b.state.draft, null);
});

test("残せなかったら false を返し続け、前の控えはそのまま。keeps は控えの実物と比べる", () => {
  const b = box();
  const k = b.open();
  k.changed(d("a"));
  assert.equal(k.flush(), true);
  b.state.full = true;
  k.changed(d("長い文"));
  assert.equal(k.flush(), false);
  assert.equal(k.flush(), false);
  assert.equal(k.keeps("a"), true);
  assert.equal(k.keeps("長い文"), false);
  // 前に残した控えは、自分のものなので消せる
  k.clear();
  assert.equal(b.state.draft, null);
  assert.equal(k.flush(), true);
});
