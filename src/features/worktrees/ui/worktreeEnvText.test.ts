import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorktreeEnv } from "@shared/worktrees/envTypes";
import { removalChecks } from "./worktreeEnvText";

const env: WorktreeEnv = { range_start: 20100, host: null, app_url: null, slots: [], compose_names: [{ dir: "", name: "app-feat" }], rewritten: [], issues: [], blocked: null };

test("消す確認のチェックの並びは コンテナとデータ → 接続 → ターミナル で、あるものだけ。選んだ状態を API の項目に戻す", () => {
  const all = removalChecks(env, [{ name: "db" }], [{ title: "dev", command: "npm run dev" }]);
  assert.deepEqual(
    all.checks.map((c) => c.label),
    ["コンテナとデータも消す", "この接続も消す", "開いているターミナル 1 個も閉じる（npm run dev）"],
  );
  assert.deepEqual(all.read([true, false, false]), { downVolumes: true, dropDbConnections: false, closeTerminals: false });

  const onlyTerminals = removalChecks(null, [], [{ title: "dev", command: null }]);
  assert.equal(onlyTerminals.checks.length, 1);
  assert.deepEqual(onlyTerminals.read([false]), { downVolumes: false, dropDbConnections: false, closeTerminals: false });
});

test("消す確認のチェック: ターミナルを出さなかったときは閉じる（確かめたあとに開いたものを、ゴミ箱の中で動かし続けない）", () => {
  const none = removalChecks(null, [], []);
  assert.deepEqual(none.checks, []);
  assert.deepEqual(none.read([]), { downVolumes: false, dropDbConnections: false, closeTerminals: true });
});
