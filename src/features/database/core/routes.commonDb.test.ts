// API のテスト: 共通の接続（共通の見えないプロジェクト kind=common の接続。全 DB の「共通の接続」の欄が使う。受け口はプロジェクトの接続と同じ）
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import type { DbConnection } from "@shared/database/types";
import { setup } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { makeSqlite, sqliteBody } from "@/features/database/core/testing";

/** テストのコアと、共通のプロジェクト（本体は AI の作業フォルダの代わりの一時フォルダ） */
function withCommon() {
  const ctx = setup({ features: ["database"] });
  const common = ctx.store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  return { ...ctx, common };
}

test("共通の接続: 共通のプロジェクトの ID で作る・一覧・つなぐ・消す。プロジェクトの一覧には出ず、プロジェクトの ID では引けない", async () => {
  const { call, project, common } = withCommon();
  const file = makeSqlite(tempDir());
  const base = `/api/projects/${common.id}/db-connections`;
  const created = await call("POST", base, sqliteBody({ name: "共有の DB", file_path: file, ai_access: "none" }));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const c = created.body as DbConnection;
  assert.equal(c.project_id, common.id);
  assert.equal(c.ai_access, "none");
  assert.deepEqual(((await call("GET", base)).body as DbConnection[]).map((x) => x.name), ["共有の DB"]);
  assert.deepEqual((await call("GET", `/api/projects/${project.id}/db-connections`)).body, []);
  assert.deepEqual((await call("GET", `${base}/${c.id}/databases`)).body, { databases: ["main"], current: "main", has_schemas: false });
  assert.equal((await call("GET", `/api/projects/${project.id}/db-connections/${c.id}/databases`)).status, 404);
  assert.equal((await call("DELETE", `${base}/${c.id}`)).status, 204);
  assert.deepEqual((await call("GET", base)).body, []);
});

test("共通の接続: SQLite のファイルは / か ~ から（相対のパスは作る・変える・試すとも断る）。取り込みの案は共通の本体（AI の作業フォルダ）を探さない", async () => {
  const { call, common } = withCommon();
  const base = `/api/projects/${common.id}/db-connections`;
  // 作業フォルダに同じ名前のファイルがあっても、相対のパスでは指せない
  makeSqlite(common.repo_path);
  const relative = await call("POST", base, sqliteBody());
  assert.equal(relative.status, 400);
  assert.match(relative.body.error, /共通の接続の SQLite のファイルは、\/ か ~ から/);
  const tested = (await call("POST", `${base}/test`, sqliteBody())).body;
  assert.equal(tested.ok, false);
  assert.match(tested.error, /共通の接続の SQLite のファイル/);
  const c = (await call("POST", base, sqliteBody({ file_path: makeSqlite(tempDir()) }))).body as DbConnection;
  assert.equal((await call("PATCH", `${base}/${c.id}`, { file_path: "app.db" })).status, 400);
  assert.deepEqual((await call("GET", `${base}/import`)).body, []);
});

test("共通の接続: プロジェクトの接続を写すと、SQLite の相対のパスは写す元のプロジェクトのフォルダの絶対のパスになる（プロジェクトの間ではそのまま）", async () => {
  const { call, project, store, common } = withCommon();
  makeSqlite(project.repo_path);
  const from = (await call("POST", `/api/projects/${project.id}/db-connections`, sqliteBody())).body as DbConnection;
  const copied = (await call("POST", `/api/projects/${common.id}/db-connections/copy`, { from_id: from.id, copy_password: false })).body as DbConnection;
  assert.equal(copied.project_id, common.id);
  assert.equal(copied.file_path, path.join(project.repo_path, "app.db"));
  assert.equal((await call("GET", `/api/projects/${common.id}/db-connections/${copied.id}/databases`)).status, 200);
  // ~ から書いたものはそのまま
  const home = (await call("POST", `/api/projects/${project.id}/db-connections`, sqliteBody({ name: "家", file_path: "~/no-such-kickoff-test.db" }))).body as DbConnection;
  assert.equal(((await call("POST", `/api/projects/${common.id}/db-connections/copy`, { from_id: home.id, copy_password: false })).body as DbConnection).file_path, "~/no-such-kickoff-test.db");
  // プロジェクトの間では相対のまま（写した先のフォルダの同じ場所）
  const other = store.projects.create({ name: "other", repo_path: tempDir(), provider: "claude" });
  assert.equal(((await call("POST", `/api/projects/${other.id}/db-connections/copy`, { from_id: from.id, copy_password: false })).body as DbConnection).file_path, "app.db");
});
