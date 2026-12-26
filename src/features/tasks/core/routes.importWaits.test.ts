// API のテスト: 控えの完了待ちの取り込み（消して戻す・入れない待ち・手で書いた理由）。決まりは waitModel.ts の splitRestoredWaits
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { TASK_BACKUP_FILE } from "@shared/tasks/names";
import type { TaskDetail } from "@shared/tasks/types";
import { setup } from "@/app/core/testing/testServer";

const AT = "2026-12-01T00:00:00.000Z";

function setupImportWaits() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const params = (number: number) => ({ projectId, number });
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: params(number) })).body as TaskDetail;
  const waits = async (number: number) => (await detail(number)).task.waits.map((w) => [w.number, w.name, w.reason]);
  const wait = async (number: number, target: number, reason: string) => {
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/waits", { params: params(number), body: { add: [{ number: target, reason }], remove: [], reasons: [] } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const importFolders = async (...folders: string[]) => (await t.api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders } })).body;
  const tasks = async (...names: string[]) => {
    for (const name of names) assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).status, 201);
  };
  /** タスクを消し、そのフォルダをゴミ箱から戻したのと同じ形で置き直す関数を返す（written = 手で書き換えた控えの待ち） */
  const remove = async (number: number, folder: string, written?: unknown[]) => {
    const saved = path.join(root, "..", `控え${number}`);
    fs.cpSync(path.join(root, folder), saved, { recursive: true });
    assert.equal((await t.api("DELETE /api/projects/:projectId/tasks/:number", { params: params(number) })).status, 204);
    return () => {
      fs.cpSync(saved, path.join(root, folder), { recursive: true });
      if (!written) return;
      const file = path.join(root, folder, TASK_BACKUP_FILE);
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), waits: written }));
    };
  };
  return { ...t, detail, waits, wait, importFolders, tasks, remove };
}

test("待つ側を消して取り込むと、待ちが戻る。相手を消すと「見つからない」になり、取り込むと戻る", async () => {
  const { detail, waits, wait, importFolders, tasks, remove } = setupImportWaits();
  await tasks("待つ側", "相手");
  await wait(1, 2, "同じ画面");
  const at = (await detail(1)).task.waits[0]!.created_at;
  const putBackTarget = await remove(2, "0002_相手");
  assert.deepEqual(await waits(1), [[2, null, "同じ画面"]]);

  // 相手がまだないうちに待つ側を取り込んでも、待ちは入る
  const putBackWaiter = await remove(1, "0001_待つ側");
  putBackWaiter();
  assert.deepEqual((await importFolders("0001_待つ側")).dropped_waits, []);
  assert.deepEqual([await waits(1), (await detail(1)).task.waits[0]!.created_at], [[[2, null, "同じ画面"]], at]);
  putBackTarget();
  await importFolders("0002_相手");
  assert.deepEqual(await waits(1), [[2, "相手", "同じ画面"]]);
});

test("入れない待ち: 自分・同じ相手の 2 つ目・待ち合い。残りは入れて取り込みを止めず、結果と記録に残す", async () => {
  const { detail, waits, importFolders, tasks, remove } = setupImportWaits();
  await tasks("待つ側", "待ち合い", "ふつう");
  const putBack = await remove(1, "0001_待つ側", [
    { number: 1, reason: null, created_at: AT },
    { number: 3, reason: "先", created_at: AT },
    { number: 3, reason: "後", created_at: AT },
    { number: 2, reason: "互い", created_at: AT },
  ]);
  putBack();
  const first = await importFolders("0001_待つ側");
  const dropped = [
    { target: 1, reason: null, why: "自分自身は待てません" },
    { target: 3, reason: "後", why: "同じ相手が 2 つあります" },
  ];
  assert.deepEqual([first.imported, first.dropped_waits], [[1], dropped.map((w) => ({ number: 1, ...w }))]);
  assert.deepEqual(await waits(1), [
    [2, "待ち合い", "互い"],
    [3, "ふつう", "先"],
  ]);
  assert.deepEqual(
    (await detail(1)).events.flatMap((e) => (e.detail.kind === "waits_dropped" ? [e.detail.waits] : [])),
    [dropped],
  );

  // 0001 が 0002 を待っているので、0001 を待つと書いてある 0002 は、その待ちだけを落とす
  const putBackLoop = await remove(2, "0002_待ち合い", [{ number: 1, reason: null, created_at: AT }]);
  putBackLoop();
  const second = await importFolders("0002_待ち合い");
  assert.deepEqual([second.imported, second.dropped_waits], [[2], [{ number: 2, target: 1, reason: null, why: "互いに待ち合う形になります" }]]);
  assert.deepEqual(await waits(2), []);
});

test("手で書いた理由: 長すぎれば 200 字で切り、空白だけなら「なし」にする", async () => {
  const { waits, importFolders, tasks, remove } = setupImportWaits();
  await tasks("待つ側", "相手 A", "相手 B");
  const putBack = await remove(1, "0001_待つ側", [
    { number: 2, reason: "あ".repeat(201), created_at: AT },
    { number: 3, reason: "  ", created_at: AT },
  ]);
  putBack();
  await importFolders("0001_待つ側");
  assert.deepEqual(await waits(1), [
    [2, "相手 A", "あ".repeat(200)],
    [3, "相手 B", null],
  ]);
});
