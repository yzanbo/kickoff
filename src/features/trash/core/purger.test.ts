// 本当に消す処理の結果（消した・外した・理由を付けて残した）と、まとめて消すときの順番・打ち切りを種類に任せる所
import assert from "node:assert/strict";
import { test } from "vitest";
import { TRASH_KEEP_MS } from "@shared/trash/types";
import { setup } from "@/app/core/testing/testServer";
import type { PurgeOutcome } from "./kinds";

/** 会話記録の行を 3 つ置き、名前ごとに決めた結果を返す種類を登録する */
function prepare(outcomes: Record<string, () => PurgeOutcome | void>) {
  const server = setup({ features: ["trash", "projects"] });
  const { trashBin, project, trashClock } = server;
  const limited: boolean[] = [];
  trashBin.registerKind({
    kind: "session",
    purge: (item, ctx) => {
      limited.push(ctx.limited);
      return outcomes[item.label]();
    },
  });
  const rows = Object.keys(outcomes).map((label) => trashBin.addRecord({ project_id: project.id, kind: "session", label, details: { session_id: label, cause: "unused" } }));
  return { ...server, rows, limited, expire: () => (trashClock.now += TRASH_KEEP_MS + 60_000) };
}

test("完全に消す: 残したものは理由を付けて行に残し、外したものは行だけを消す。消した数には入れない", async () => {
  const t = prepare({ 消える: () => undefined, 使用中: () => ({ kind: "released" }), 参照あり: () => ({ kind: "kept", reason: "referenced" }) });
  const [gone, released, kept] = t.rows;
  const res = await t.api("POST /api/trash/purge", { body: { ids: t.rows.map((r) => r.id) } });
  assert.deepEqual(res.body, { purged: 1, released: 1, kept: [{ id: kept.id, label: "参照あり", reason: "referenced" }] });
  assert.equal(t.store.trash.get(gone.id), null);
  assert.equal(t.store.trash.get(released.id), null);
  assert.deepEqual(t.limited, [false, false, false]);

  const row = (await t.api("GET /api/trash/:itemId", { params: { itemId: kept.id } })).body;
  assert.equal(row.kept_reason, "referenced");
  assert.equal(row.session_cause, "unused");
  // 試した時刻は、前からの覚え書きに足す
  assert.deepEqual(t.store.trash.get(kept.id)?.details, { session_id: "参照あり", cause: "unused", kept_reason: "referenced", tried_at: new Date(t.trashClock.now).toISOString() });

  const one = await t.api("DELETE /api/trash/:itemId", { params: { itemId: kept.id } });
  assert.deepEqual([one.status, one.body.purged, one.body.kept[0].reason], [200, 0, "referenced"]);
});

test("片付け: 残したものは次の片付けで試し直し、消えたら行も消える", async () => {
  let answer: PurgeOutcome = { kind: "kept", reason: "cli_missing" };
  const t = prepare({ 会話: () => answer });
  t.expire();
  await t.trashBin.sweep();
  assert.equal(t.store.trash.get(t.rows[0].id)?.kept_reason, "cli_missing");
  answer = { kind: "purged" };
  await t.trashBin.sweep();
  assert.equal(t.store.trash.get(t.rows[0].id), null);
  assert.deepEqual(t.limited, [true, true]);
});

test("まとめて消す順番を種類が決められる。試さなかったものは何も変えず、失敗したものは残して続ける", async () => {
  const t = prepare({ a: () => undefined, b: () => undefined, c: () => undefined });
  const seen: (string | null)[] = [];
  t.trashBin.registerKind({
    kind: "session",
    purge: (item) => (item.label === "b" ? Promise.reject(new Error("消せない")) : { kind: "purged" }),
    purgeEach: async (items, purge) => {
      for (const item of [...items].sort((x, y) => y.label.localeCompare(x.label)).slice(0, 2)) seen.push(`${item.label}:${(await purge(item))?.kind ?? null}`);
    },
  });
  const { outcomes, failures } = await t.trashBin.purgeAll(t.rows, { limited: true, signal: new AbortController().signal });
  assert.deepEqual(seen, ["c:purged", "b:null"]);
  assert.deepEqual([outcomes.size, failures.map((f) => f.item.label)], [1, ["b"]]);
  assert.deepEqual(t.rows.map((r) => Boolean(t.store.trash.get(r.id))), [true, true, false]);
});
