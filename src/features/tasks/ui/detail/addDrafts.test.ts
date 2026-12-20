import assert from "node:assert/strict";
import { test } from "vitest";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "@/features/tasks/ui/storage";
import { listDraftTarget, stepDraftBody, submitAddDraft } from "./addDrafts";

installMemoryStorage();

const settingOf = storage.settings.addDraft;

test("リストの欄はそのリストへ、リストがない欄は足す先を指定せず送る", () => {
  assert.deepEqual(stepDraftBody(listDraftTarget(12), "a"), { text: "a", list_id: 12 });
  assert.deepEqual(stepDraftBody("current", "b"), { text: "b" });
});

test("送信中は保存に残し、同じ欄の送信を重ねず、成功した書き込みだけ消す", async () => {
  const key = "1:2:list:3";
  const setting = settingOf(key);
  const other = settingOf("1:2:list:4");
  const draft = { text: " a ", revision: "a" };
  writeSetting(setting, draft);
  writeSetting(other, { text: "b", revision: "b" });
  const sent = Promise.withResolvers<string>();
  const reply = Promise.withResolvers<boolean>();
  const pending = submitAddDraft(key, (text) => {
    sent.resolve(text);
    return reply.promise;
  });
  try {
    assert.equal(await sent.promise, "a");
    assert.deepEqual(readSetting(setting), draft);
    assert.equal(submitAddDraft(key, () => assert.fail("重ねて送らない")), pending);
  } finally {
    reply.resolve(true);
    assert.equal(await pending, true);
  }
  assert.equal(readSetting(setting), null);
  assert.equal(readSetting(other)?.text, "b");
});

test("失敗の応答でも例外でも保存に残る", async () => {
  const key = "1:3:current";
  const draft = { text: "a", revision: "a" };
  const setting = settingOf(key);
  writeSetting(setting, draft);
  assert.equal(await submitAddDraft(key, async () => false), false);
  assert.deepEqual(readSetting(setting), draft);
  assert.equal(await submitAddDraft(key, async () => { throw new Error("送れない"); }), false);
  assert.deepEqual(readSetting(setting), draft);
});

test("送信中に同じ文を書き直しても、古い成功応答で消えない", async () => {
  const key = "1:4:current";
  const setting = settingOf(key);
  const newer = { text: "a", revision: "new" };
  writeSetting(setting, { text: "a", revision: "old" });
  assert.equal(await submitAddDraft(key, async () => {
    writeSetting(setting, null);
    writeSetting(setting, newer);
    return true;
  }), true);
  assert.deepEqual(readSetting(setting), newer);
});

test("別ウィンドウが欄をロックしている間は予約も送信もしない", async () => {
  const key = "1:5:current";
  const setting = settingOf(key);
  writeSetting(setting, { text: "a", revision: "a" });
  await navigator.locks.request(setting.key, async () => {
    assert.equal(await submitAddDraft(key, () => assert.fail("ロック中は送らない")), false);
  });
  assert.equal(readSetting(setting)?.text, "a");
});
