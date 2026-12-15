import assert from "node:assert/strict";
import { test } from "vitest";
import { confirmUnlessSkipped } from "./confirmUnlessSkipped";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { defineSettings, flag, readSetting } from "@/foundation/ui/storage";

installMemoryStorage();

const SKIP = { label: "次からは確かめない", backIn: "テスト" };
const storage = defineSettings("kitTest", { confirmThing: flag(true) });

test("確かめにチェックを添え、チェックせずに実行すれば設定はそのまま", async () => {
  const asked = answerConfirm(false);
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), true);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0]?.kind === "confirm" ? asked[0].checks?.map((c) => c.label) : null, ["次からは確かめない（設定の「テスト」で戻せます）"]);
  assert.equal(readSetting(storage.settings.confirmThing), true);
});

test("キャンセルなら false で、チェックしていても設定は変えない", async () => {
  const asked = answerConfirm({ ok: false, checked: true });
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), false);
  assert.equal(asked.length, 1);
  assert.equal(readSetting(storage.settings.confirmThing), true);
});

test("チェックして実行すると設定を切り、次からは聞かずに true", async () => {
  answerConfirm(true);
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), true);
  assert.equal(readSetting(storage.settings.confirmThing), false);
  const asked = answerConfirm(null);
  assert.equal(await confirmUnlessSkipped(storage.settings.confirmThing, { title: "消しますか？" }, SKIP), true);
  assert.equal(asked.length, 0);
});
