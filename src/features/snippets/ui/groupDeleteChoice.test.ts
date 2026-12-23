import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { SnippetInGroup } from "@shared/snippets/types";
import { snippetGroupDeleteChoice } from "./groupDeleteChoice";

const group = { id: 7, name: "仕事", position: 1, created_at: "" };

/** グループの定型文の応答を決める（null なら読めない） */
function answer(snippets: SnippetInGroup[] | null): void {
  vi.stubGlobal("fetch", async () => (snippets ? Response.json(snippets) : Response.json({ error: "読めません" }, { status: 500 })));
  onTestFinished(() => void vi.unstubAllGlobals());
}

test("グループを消す確かめ: 定型文の件数と名前を出し、初めは使い続ける。選んだものを送る値にする", async () => {
  answer([1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `文${id}`, shared: false })));
  const question = await snippetGroupDeleteChoice.ask(group, false);
  assert.ok(question);
  assert.match(question.message, /6 件あります: 「文1」「文2」「文3」「文4」「文5」 ほか 1 件$/);
  assert.equal(question.select.initial, "keep");
  assert.deepEqual(question.select.options.map((o) => o.label), ["いま入っているプロジェクトで使い続ける", "定型文も削除する"]);
  assert.deepEqual(question.valueOf("keep"), { kind: "keep" });
  assert.deepEqual(question.valueOf("delete"), { kind: "delete", seen: [1, 2, 3, 4, 5, 6] });
});

test("グループを消す確かめ: 空のグループでは「使うプロジェクトなしで残す」。ほかでも使うものがあれば、消さないことを添える", async () => {
  answer([
    { id: 1, name: "確認", shared: true },
    { id: 2, name: "だけ", shared: false },
  ]);
  const question = await snippetGroupDeleteChoice.ask(group, true);
  assert.equal(question?.select.options[0].label, "使うプロジェクトなしで残す");
  assert.match(question?.message ?? "", /消さず、このグループだけを外します/);
  // 消すと見せたものだけを送る
  assert.deepEqual(question?.valueOf("delete"), { kind: "delete", seen: [2] });
});

test("グループを消す確かめ: 定型文がなければ聞かず、読めなければ投げる（グループは消さない）", async () => {
  answer([]);
  assert.equal(await snippetGroupDeleteChoice.ask(group, false), null);
  answer(null);
  await assert.rejects(async () => snippetGroupDeleteChoice.ask(group, false));
});
