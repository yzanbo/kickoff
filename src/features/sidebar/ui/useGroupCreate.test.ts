import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { test, vi } from "vitest";
import { settle } from "@shared/foundation/testing/async";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { useGroupCreate } from "./useGroupCreate";

/** 書き始めた入力欄（hook を 1 回描いて受ける。描いている途中の state の変更なので、その場で描き直される）と、呼ばれた順 */
function startedCreate() {
  const calls: string[] = [];
  let creating!: ReturnType<typeof useGroupCreate>;
  function Probe() {
    creating = useGroupCreate({ projectId: 7, onStart: () => calls.push("始めた"), onCreated: () => calls.push("作れた") });
    if (!creating.on) creating.start();
    return null;
  }
  renderToString(createElement(Probe));
  assert.equal(creating.on, true);
  return { creating, calls };
}

/** コアの答え（作れた・断った）を差し替え、頼んだものを残す */
function answerCore(response: () => Response): string[] {
  const sent: string[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push([init.method, url, init.body].join(" "));
    return Promise.resolve(response());
  });
  return sent;
}

test("グループを作り始めただけ・やめたときは、作れたと知らせない（まとめ方は変わらない）", async () => {
  const sent = answerCore(() => Response.json({}));
  const { creating, calls } = startedCreate();
  creating.cancel();
  await settle();
  assert.deepEqual(calls, ["始めた"]);
  assert.deepEqual(sent, []);
});

test("グループを作れたら、そのあとで知らせる（まとめ方をグループ別にする）", async () => {
  const sent = answerCore(() => Response.json({}));
  const { creating, calls } = startedCreate();
  creating.submit("調べもの");
  assert.deepEqual(calls, ["始めた"]);
  await settle();
  assert.deepEqual(calls, ["始めた", "作れた"]);
  assert.deepEqual(sent, ['POST /api/projects/7/groups {"name":"調べもの"}']);
});

test("グループを作れなかったら、お知らせを出して、作れたと知らせない", async () => {
  answerCore(() => Response.json({ error: "作れない" }, { status: 409 }));
  const asked = answerConfirm(null);
  const { creating, calls } = startedCreate();
  creating.submit("調べもの");
  await settle();
  assert.deepEqual(calls, ["始めた"]);
  assert.deepEqual(
    asked.map((a) => [a.title, a.message]),
    [["チャットのグループを作成できませんでした", "作れない"]],
  );
});
