import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";
import { settle } from "@shared/foundation/testing/async";
import { CHAT_GROUP_NAME_MAX } from "@shared/groups/types";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { askNewGroupName, createGroup, deleteGroup, renameGroup, runWithAlert } from "./groupDialogs";
import { GroupNameInput } from "./GroupNameInput";

test("グループの名前を書く所（ダイアログ・見出しの入力欄）は、コアが受ける長さまでしか打てない", () => {
  const asked = answerConfirm(null);
  void askNewGroupName();
  const [dialog] = asked;
  assert.equal(dialog.kind === "prompt" && dialog.maxLength, CHAT_GROUP_NAME_MAX);
  for (const group of [undefined, { name: "調べもの" }]) {
    const html = renderToStaticMarkup(createElement(GroupNameInput, { group, onSubmit: () => {}, onCancel: () => {} }));
    assert.match(html, new RegExp(`maxLength="${CHAT_GROUP_NAME_MAX}"`));
  }
});

test("createGroup: 作れなかったら、お知らせを出して false を返す（投げない）", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error: "作れない" }, { status: 500 })));
  const asked = answerConfirm(null);
  assert.equal(await createGroup(1, "名前"), false);
  assert.deepEqual(
    asked.map((a) => a.title),
    ["チャットのグループを作成できませんでした"],
  );
});

test("createGroup: 作れたら、何も出さずに true を返す", async () => {
  const sent: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return Promise.resolve(Response.json({}));
  });
  const asked = answerConfirm(null);
  assert.equal(await createGroup(1, "名前"), true);
  assert.deepEqual(sent, [{ url: "/api/projects/1/groups", body: { name: "名前" } }]);
  assert.deepEqual(asked, []);
});

test("runWithAlert: 失敗したら、渡した題のお知らせを出す", async () => {
  const asked = answerConfirm(null);
  runWithAlert(() => Promise.reject(new Error("消せない")), "チャットのグループを削除できませんでした");
  await settle();
  assert.deepEqual(
    asked.map((a) => a.title),
    ["チャットのグループを削除できませんでした"],
  );
});

test("runWithAlert: うまくいったら、何も出さない", async () => {
  const asked = answerConfirm(null);
  runWithAlert(() => Promise.resolve(), "チャットのグループを削除できませんでした");
  await settle();
  assert.deepEqual(asked, []);
});

/** 通信だけを差し替え、コアに頼んだ変更を残す（どれも断る） */
function refuseAll(): string[] {
  const sent: string[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push([init.method, url, init.body].filter(Boolean).join(" "));
    return Promise.resolve(Response.json({ error: "断る" }, { status: 409 }));
  });
  return sent;
}

test("renameGroup: 変えられなかったら、名前の変更の題でお知らせを出す", async () => {
  const sent = refuseAll();
  const asked = answerConfirm(null);
  renameGroup({ id: 3 }, "新しい名前");
  await settle();
  assert.deepEqual(sent, ['PATCH /api/groups/3 {"name":"新しい名前"}']);
  assert.deepEqual(
    asked.map((a) => [a.title, a.message]),
    [["チャットのグループの名前を変更できませんでした", "断る"]],
  );
});

test("deleteGroup: 確かめでやめたら、消さない", async () => {
  const sent = refuseAll();
  const asked = answerConfirm(null);
  await deleteGroup({ id: 3, name: "調べもの" });
  await settle();
  assert.deepEqual(
    asked.map((a) => a.title),
    ["チャットのグループ「調べもの」を削除しますか？"],
  );
  assert.deepEqual(sent, []);
});

test("deleteGroup: 確かめてから消す。消せなかったら、削除の題でお知らせを出す", async () => {
  const sent = refuseAll();
  const asked = answerConfirm(false);
  await deleteGroup({ id: 3, name: "調べもの" });
  await settle();
  assert.deepEqual(sent, ["DELETE /api/groups/3"]);
  assert.deepEqual(
    asked.slice(1).map((a) => [a.title, a.message]),
    [["チャットのグループを削除できませんでした", "断る"]],
  );
});
