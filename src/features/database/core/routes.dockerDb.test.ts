// Docker の画面の「DB で開く」: 行き先の API（受け口は database）と、Docker の画面の案（docker:…）の取り込み（偽の docker を PATH の代わりに渡す）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { DbConnection } from "@shared/database/types";
import type { DockerDbTarget } from "@shared/database/types";
import { DOCKER_DB_NO_PORT} from "@shared/docker/types";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { setup } from "@/app/core/testing/testServer";

const pg = { image: "postgres:16", environment: { POSTGRES_USER: "app", POSTGRES_PASSWORD: "secret", POSTGRES_DB: "app_dev" }, ports: [{ target: 5432, published: "5433" }] };

/** プロジェクトに compose.yaml を置き、db（ポートを出す）・hidden（出さない）・redis の設定を答える。見出しのキーを返す */
async function withDbCompose(s: ReturnType<typeof setup>) {
  fs.writeFileSync(path.join(s.project.repo_path, "compose.yaml"), "services: {}\n");
  const { ports: _p, ...hidden } = pg;
  s.dockerFake.set([{ match: "config --format json", stdout: JSON.stringify({ name: "app", services: { db: pg, hidden, redis: { image: "redis:7" } } }) }]);
  const list = (await s.api("GET /api/projects/:projectId/docker", { params: { projectId: s.project.id } })).body;
  return list.composes[0].key;
}

const target = async (s: ReturnType<typeof setup>, compose: string, service: string) =>
  s.api("GET /api/projects/:projectId/docker/db", { params: { projectId: s.project.id }, query: { compose: compose, service: service } });

test("Docker の DB で開く: 登録していなければ取り込みの案（パスワードは返さない）、ポートを出していなければ押せない理由", async () => {
  const s = setup({ features: ["database"] });
  const compose = await withDbCompose(s);
  const res = await target(s, compose, "db");
  assert.equal(res.status, 200);
  const body = res.body as DockerDbTarget;
  assert.equal(body.connection_id, null);
  assert.equal(body.blocked, null);
  assert.ok(body.candidate);
  assert.match(body.candidate.key, /^docker:db:/);
  assert.equal(body.candidate.host, "localhost");
  assert.equal(body.candidate.port, 5433);
  assert.equal(body.candidate.database, "app_dev");
  assert.equal(body.candidate.has_password, true);
  assert.ok(!JSON.stringify(body).includes("secret"));

  assert.deepEqual((await target(s, compose, "hidden")).body, { connection_id: null, candidate: null, blocked: DOCKER_DB_NO_PORT });
  assert.equal((await target(s, compose, "redis")).status, 400);
  assert.equal((await target(s, "nothing", "db")).status, 404);
});

test("Docker の DB で開く: 案の key で取り込むと作られ（パスワードも compose から）、次からはその接続を指す", async () => {
  const s = setup({ features: ["database"] });
  const compose = await withDbCompose(s);
  const { candidate } = (await target(s, compose, "db")).body as DockerDbTarget;
  assert.ok(candidate);
  const created = await s.call("POST", `/api/projects/${s.project.id}/db-connections/import`, { items: [{ key: candidate.key, name: candidate.name, environment: "local" }] });
  assert.equal(created.status, 201);
  const [conn] = created.body as DbConnection[];
  assert.equal(conn.port, 5433);
  assert.equal(conn.username, "app");
  assert.equal(conn.has_password, true);
  // 本体の DB から作った接続は、どのワークツリーのものでもない
  assert.equal(conn.worktree_path, null);
  assert.equal(((await target(s, compose, "db")).body as DockerDbTarget).connection_id, conn.id);

  // ポートを出していないサービスの案は作れない
  const hiddenKey = candidate.key.replace(/^docker:db:/, "docker:hidden:");
  assert.equal((await s.call("POST", `/api/projects/${s.project.id}/db-connections/import`, { items: [{ key: hiddenKey, name: "x", environment: "local" }] })).status, 400);
});

test("Docker の DB で開く: 同じ種類・この Mac の中のホスト・ポートの登録済みの接続があれば、それを指す", async () => {
  const s = setup({ features: ["database"] });
  const compose = await withDbCompose(s);
  const res = await s.call("POST", `/api/projects/${s.project.id}/db-connections`, { name: "手で登録", engine: "postgres", environment: "local", host: "127.0.0.1", port: 5433, database: "other", username: "app", file_path: null, ssl: null, read_only: false, ai_access: "allow" });
  assert.equal(res.status, 201);
  assert.deepEqual((await target(s, compose, "db")).body, { connection_id: (res.body as DbConnection).id, candidate: null, blocked: null });
});

test("Docker の DB で開く: ワークツリーの DB から作った接続は、そのワークツリーを覚える（消すとき一緒に消せる）", async () => {
  const s = setup({ features: ["database"] });
  gitRepo({ dir: s.project.repo_path, files: { "compose.yaml": "services: {}\n", ".gitignore": ".env\n" } });
  s.dockerFake.set([{ match: "config --format json", stdout: JSON.stringify({ name: "app", services: { db: pg } }) }]);
  const made = await s.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: s.project.id }, body: { branch: "feat/x" } });
  const wt = (made.body as { path: string; main: boolean }[]).find((w) => !w.main)!;
  const list = (await s.api("GET /api/projects/:projectId/docker", { params: { projectId: s.project.id } })).body;
  const compose = list.composes.find((c) => c.worktree_path === wt.path);
  assert.ok(compose);
  const { candidate } = (await target(s, compose.key, "db")).body as DockerDbTarget;
  assert.ok(candidate);
  const created = await s.call("POST", `/api/projects/${s.project.id}/db-connections/import`, { items: [{ key: candidate.key, name: candidate.name, environment: "local" }] });
  assert.equal((created.body as DbConnection[])[0].worktree_path, wt.path);
});
