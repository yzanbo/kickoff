import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { setAskHost, type AskRequest } from "./ask";
import { confirmUnlessSkipped } from "./confirmUnlessSkipped";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { defineSettings, flag, readSetting } from "@/foundation/ui/storage";

installMemoryStorage();

const SKIP = { label: "次からは確かめない", backIn: "テスト" };
const storage = defineSettings("kitTest", { confirmThing: flag(true) });

/** 確かめのダイアログに answer（null はキャンセル。真偽値はチェックの状態で実行）で答え、出た依頼を覚える */
function answer(reply: boolean | null): AskRequest[] {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "confirm") req.resolve(reply !== null, (req.checks ?? []).map(() => reply === true), "");
  });
  onTestFinished(() => setAskHost(undefined));
  return asked;
}

test("確かめにチェックを添え、チェックせずに実行すれば設定はそのまま", async () => {
  const asked = answer(false);
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), true);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0]?.kind === "confirm" ? asked[0].checks?.map((c) => c.label) : null, ["次からは確かめない（設定の「テスト」で戻せます）"]);
  assert.equal(readSetting(storage.settings.confirmThing), true);
});

test("キャンセルなら false で、チェックしていても設定は変えない", async () => {
  answer(null);
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), false);
  assert.equal(readSetting(storage.settings.confirmThing), true);
});

test("チェックして実行すると設定を切り、次からは聞かずに true", async () => {
  answer(true);
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), true);
  assert.equal(readSetting(storage.settings.confirmThing), false);
  const asked = answer(null);
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), true);
  assert.equal(asked.length, 0);
});
