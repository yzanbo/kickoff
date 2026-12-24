import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "@/features/tasks/ui/storage";
import { allowTaskDrafts, forgetTaskDrafts, listDraftTarget, moveCurrentDraft, stepDraftBody, submitAddDraft, taskDraftRemoval, writeAddDraft } from "./addDrafts";

const { local } = installMemoryStorage();

const settingOf = storage.settings.addDraft;
const submitVisible = (key: string, send: (text: string) => Promise<boolean>) => submitAddDraft(key, readSetting(settingOf(key))?.revision ?? null, send);

test("リストの欄はそのリストへ、リストがない欄は足す先を指定せず送る", () => {
  assert.deepEqual(stepDraftBody(listDraftTarget(12), "a"), { text: "a", list_id: 12 });
  assert.deepEqual(stepDraftBody("current", "b"), { text: "b", list_kind: "impl" });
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
  const pending = submitVisible(key, (text) => {
    sent.resolve(text);
    return reply.promise;
  });
  try {
    assert.equal(await sent.promise, "a");
    assert.deepEqual(readSetting(setting), draft);
    assert.equal(submitVisible(key, () => assert.fail("重ねて送らない")), pending);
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
  assert.equal(await submitVisible(key, async () => false), false);
  assert.deepEqual(readSetting(setting), draft);
  assert.equal(await submitVisible(key, async () => { throw new Error("送れない"); }), false);
  assert.deepEqual(readSetting(setting), draft);
});

test("送信中に同じ文を書き直しても、古い成功応答で消えない", async () => {
  const key = "1:4:current";
  const setting = settingOf(key);
  const newer = { text: "a", revision: "new" };
  writeSetting(setting, { text: "a", revision: "old" });
  assert.equal(await submitVisible(key, async () => {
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
    assert.equal(await submitVisible(key, () => assert.fail("ロック中は送らない")), false);
  });
  assert.equal(readSetting(setting)?.text, "a");
});

test("タスクを消すとそのタスクの欄だけが消え、遅い失敗応答でも復活しない", async () => {
  const key = "2:3:current";
  const setting = settingOf(key);
  const review = settingOf("2:3:review:5:spec");
  const other = settingOf("2:30:current");
  const otherProject = settingOf("1:3:current");
  const draft = { text: "a", revision: "a" };
  for (const field of [setting, review, other, otherProject]) writeSetting(field, draft);
  assert.equal(await submitVisible(key, async () => {
    await forgetTaskDrafts(2, 3);
    return false;
  }), false);
  assert.equal(readSetting(setting), null);
  assert.equal(readSetting(review), null);
  assert.deepEqual(readSetting(other), draft);
  assert.deepEqual(readSetting(otherProject), draft);
});

for (const success of [true, false]) {
  test(`移し先への送信結果が ${success ? "成功" : "失敗"} のとき、移す元と送信した文を正しく片付ける`, async () => {
    const number = success ? 6 : 7;
    const from = settingOf(`1:${number}:current`);
    const toKey = `1:${number}:list:2`;
    const to = settingOf(toKey);
    const a = { text: "元", revision: "a" };
    const b = { text: "移し先", revision: "b" };
    writeSetting(from, a);
    writeSetting(to, b);
    const sent = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<boolean>();
    const shipping = submitVisible(toKey, () => {
      sent.resolve();
      return reply.promise;
    });
    await sent.promise;
    const moving = moveCurrentDraft(1, number, "list:2");
    try {
      assert.deepEqual(readSetting(from), a);
      assert.deepEqual(readSetting(to), b);
    } finally {
      reply.resolve(success);
      await Promise.all([moving, shipping]);
    }
    assert.deepEqual(readSetting(from), success ? null : a);
    assert.deepEqual(readSetting(to), success ? a : b);
  });
}

test("リストがない欄から送信中にリストができても、送信に成功した文は移さない", async () => {
  const key = "1:8:current";
  const from = settingOf(key);
  const to = settingOf("1:8:list:2");
  writeSetting(from, { text: "元", revision: "a" });
  const sent = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<boolean>();
  const shipping = submitVisible(key, () => {
    sent.resolve();
    return reply.promise;
  });
  await sent.promise;
  const moving = moveCurrentDraft(1, 8, "list:2");
  try {
    assert.equal(readSetting(to), null);
  } finally {
    reply.resolve(true);
    await Promise.all([moving, shipping]);
  }
  assert.equal(readSetting(from), null);
  assert.equal(readSetting(to), null);
});

test("移し先に保存できなければ、元の書きかけを残す", async ({ onTestFinished }) => {
  const from = settingOf("1:9:current");
  const to = settingOf("1:9:list:2");
  const draft = { text: "元", revision: "a" };
  writeSetting(from, draft);
  const denied = vi.spyOn(local, "setItem").mockImplementation(() => { throw new DOMException("保存容量", "QuotaExceededError"); });
  onTestFinished(() => denied.mockRestore());
  await moveCurrentDraft(1, 9, "list:2");
  assert.equal(readSetting(to), null);
  assert.deepEqual(readSetting(from), draft);
});

test("待機を中止した移動はロックが空いてからも実行されない", async () => {
  const from = settingOf("1:10:current");
  const to = settingOf("1:10:list:2");
  const draft = { text: "元", revision: "a" };
  writeSetting(from, draft);
  const controller = new AbortController();
  await navigator.locks.request(from.key, async () => {
    const moving = moveCurrentDraft(1, 10, "list:2", controller.signal);
    controller.abort();
    await assert.rejects(moving, { name: "AbortError" });
  });
  assert.equal(readSetting(to), null);
  assert.deepEqual(readSetting(from), draft);
});

test("画面の表示が古ければ、保存先にある新しい文を送らない", async () => {
  const key = "1:11:current";
  writeSetting(settingOf(key), { text: "別の文", revision: "other" });
  assert.equal(await submitAddDraft(key, "visible", () => assert.fail("表示していない文は送らない")), false);
  assert.equal(readSetting(settingOf(key))?.text, "別の文");
});

test("移す先への入力が先なら、移動で新しい文を上書きしない", async () => {
  const from = settingOf("1:12:current");
  const to = settingOf("1:12:list:2");
  writeSetting(from, { text: "元", revision: "source" });
  const writing = writeAddDraft("1:12:list:2", "新しい文");
  const moving = moveCurrentDraft(1, 12, "list:2");
  assert.equal(await writing, true);
  await moving;
  assert.equal(readSetting(from)?.text, "元");
  assert.equal(readSetting(to)?.text, "新しい文");
});

test("成功応答が待っている間に入力を保存した場合、その入力は消さない", async () => {
  const key = "1:13:current";
  const setting = settingOf(key);
  writeSetting(setting, { text: "先の文", revision: "older" });
  assert.equal(await submitAddDraft(key, "older", async () => {
    const writing = writeAddDraft(key, "新しい文");
    assert.equal(await writing, true);
    return true;
  }), true);
  assert.equal(readSetting(setting)?.text, "新しい文");
});

test("入力を保存できないと失敗が返り、前に保存した文は残る", async ({ onTestFinished }) => {
  const key = "1:14:current";
  const setting = settingOf(key);
  const saved = { text: "前の文", revision: "saved" };
  writeSetting(setting, saved);
  const denied = vi.spyOn(local, "setItem").mockImplementation(() => { throw new DOMException("保存容量", "QuotaExceededError"); });
  onTestFinished(async () => {
    denied.mockRestore();
    await writeAddDraft(key, "");
  });
  assert.equal(await writeAddDraft(key, "新しい文"), false);
  assert.deepEqual(readSetting(setting), saved);
  assert.equal(await submitAddDraft(key, "saved", () => assert.fail("欄に表示していない文を送らない")), false);
});

test("削除が分かったら、保存待ちの入力と削除前に要求した詳細では再保存しない", async () => {
  const key = "3:17:current";
  const before = taskDraftRemoval(3, 17);
  writeSetting(settingOf(key), { text: "元の文", revision: "older" });
  await navigator.locks.request("kickoff:tasks:add-draft-storage:3", async () => {
    const waiting = writeAddDraft(key, "保存待ちの文");
    const cleanup = forgetTaskDrafts(3, 17);
    assert.equal(allowTaskDrafts(3, 17, before), false);
    assert.equal(await writeAddDraft(key, "削除後の文"), false);
    return { waiting, cleanup };
  }).then(async ({ waiting, cleanup }) => {
    assert.equal(await waiting, false);
    await cleanup;
  });
  assert.equal(readSetting(settingOf(key)), null);
  assert.equal(allowTaskDrafts(3, 17, taskDraftRemoval(3, 17)), true);
  assert.equal(await writeAddDraft(key, "取り込み後の文"), true);
  assert.equal(readSetting(settingOf(key))?.text, "取り込み後の文");
});
