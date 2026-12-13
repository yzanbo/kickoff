// AI の探すツール・画面を開くツールに渡す Docker のサービス（コンテナ）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { DockerCompose, DockerList, DockerServiceInfo } from "@shared/docker/types";
import { makeProject } from "@shared/projects/testing";
import { dockerAiItems, pickDockerService } from "./paletteItems";

const svc = (name: string, running = 0): DockerServiceInfo => ({ name, image: "postgres:16", profiles: [], published: [], containers: [], oneoffs: [], mark: "none", running, db_kind: null });
const compose = (key: string, projectName: string | null, services: DockerServiceInfo[], worktree: string | null = null, branch: string | null = null): DockerCompose => ({
  key,
  worktree_path: worktree,
  branch,
  file: "compose.yaml",
  project_name: projectName,
  created: true,
  services,
  config_error: null,
  config_changed: false,
  shares: [],
  start_blocked: null,
  down_blocked: null,
  operation: null,
  failure: null,
});
const list = (composes: DockerCompose[], engine: DockerList["engine"] = "ok"): DockerList => ({ engine, context: null, starter: null, composes, others: [], silent: {} });

// 本体とワークツリーに同じ名前の db、本体の別の組に cache
const MAIN = compose("main", "app", [svc("db", 1), svc("web")]);
const WT = compose("wt", "app-login", [svc("db")], "/wt/login", "feat/login");
const TOOLS = compose("tools", "tools", [svc("cache"), svc("db")]);
const all = list([MAIN, WT, TOOLS]);

test("pickDockerService: 名前か「名前@組」で引く。同じ名前はチャットの作業場所 → 本体の順。決まらなければ指し直す値を添える", () => {
  assert.equal(pickDockerService(all, { worktree: "/wt/login" }, "db").compose.key, "wt");
  assert.equal(pickDockerService(all, { worktree: null }, "db@tools").compose.key, "tools");
  assert.equal(pickDockerService(all, { worktree: null }, "cache").compose.key, "tools");
  // 本体のチャットで「db」は本体の 2 つの組にあるので決まらない
  assert.throws(() => pickDockerService(all, { worktree: null }, "db"), /Docker のサービス「db」が複数あります（db@app、db@tools のどれかで指す）/);
  assert.throws(() => pickDockerService(all, { worktree: null }, "db@nope"), /Docker の画面に「db@nope」というサービスはありません/);
  assert.throws(() => pickDockerService(list([], "stopped"), { worktree: null }, "db"), /Docker のエンジンが動いていないので、サービスを選べません/);
});

test("dockerAiItems: 探すツールにサービスを組・作業場所・動いているかを添えて出し、開くのは compose のキーとその作業場所", async () => {
  const project = makeProject(3);
  const listed: number[] = [];
  const docker = dockerAiItems({
    list: async (p) => {
      listed.push(p.id);
      return all;
    },
  });
  const place = { project, projectId: 3, worktree: "/wt/login", workdir: "/wt/login", common: false };
  const hits = (await docker.search?.list(place)) ?? [];
  assert.deepEqual(
    hits.slice(0, 3).map((h) => [h.label, h.hint, h.item, h.extras]),
    [
      ["db", "Docker・app・本体・動いている", "db@app", ["app", "postgres:16"]],
      ["web", "Docker・app・本体・止まっている", "web@app", ["app", "postgres:16"]],
      ["db", "Docker・app-login・ワークツリー feat/login・止まっている", "db@app-login", ["app-login", "postgres:16"]],
    ],
  );
  assert.deepEqual(await docker.resolve(place, "db"), { item: { kind: "container", compose: "wt", service: "db", worktree: "/wt/login" }, label: "コンテナ「db」" });
  // 一覧はチャットの所のプロジェクトで読む（プロジェクトがあるかは chat が所を引くときに確かめる）
  assert.deepEqual(listed, [3, 3]);
});
