import assert from "node:assert/strict";
import { test } from "vitest";
import { mount } from "@/foundation/ui/testing/render";
import { onUnsavedChange, unsavedEntries } from "./unsaved";
import { useUnsavedEntry } from "./useUnsavedEntry";

interface Show { key: string; title: string; text: string; saved: string; on: boolean }
let show: Show;
const saves: string[] = [];
function Doc({ at: { key, title, text, saved, on } }: { at: Show }) {
  useUnsavedEntry(() => (on ? { key, title, surface: "s", dirty: () => text !== saved, save: async () => (saves.push(text), { ok: true, hash: null }), discard: () => {}, stamp: () => text, step: "body", exit: "ask", kept: () => false } : null), text !== saved);
  return <p>{text}</p>;
}
test("中身が変わっても登録はそのままで、関数は最新を見る。名前が変われば登録し直す。裏では外れ、null でも外れる", async () => {
  show = { key: "k", title: "t", text: "a", saved: "a", on: true };
  const v = await mount(() => <Doc at={show} />);
  const [first] = unsavedEntries();
  assert.equal(first.dirty(), false);
  let told = 0;
  const off = onUnsavedChange(() => told++);
  show = { ...show, text: "ab" };
  await v.draw();
  assert.equal(unsavedEntries()[0], first);
  assert.equal(first.dirty(), true);
  assert.equal(told, 1);
  show = { ...show, text: "abc" };
  await v.draw();
  assert.equal(told, 1);
  await first.save();
  assert.deepEqual(saves, ["abc"]);
  show = { ...show, title: "t2" };
  await v.draw();
  assert.equal(unsavedEntries().length, 1);
  assert.equal(unsavedEntries()[0].title, "t2");
  await v.toBack();
  assert.equal(unsavedEntries().length, 0);
  await v.toFront();
  assert.equal(unsavedEntries().length, 1);
  show = { ...show, on: false };
  await v.draw();
  assert.equal(unsavedEntries().length, 0);
  off();
});
