import assert from "node:assert/strict";
import { test } from "vitest";
import type { DockerCompose, DockerList, DockerServiceInfo } from "@shared/docker/types";
import { containerRecentRef, containerTargetOf, dockerServiceMark, dockerServiceRequest, dockerServicesOf, findDockerService } from "./dockerPaletteModel";

const svc = (name: string): DockerServiceInfo => ({ name, image: "postgres", profiles: [], published: [], containers: [], oneoffs: [], mark: "none", running: 0, db_kind: null });
const compose = (key: string, services: string[], worktree: string | null = null): DockerCompose => ({
  key,
  worktree_path: worktree,
  branch: null,
  file: "compose.yaml",
  project_name: "app",
  created: true,
  services: services.map(svc),
  config_error: null,
  config_changed: false,
  shares: [],
  start_blocked: null,
  down_blocked: null,
  operation: null,
  failure: null,
});
const list = (composes: DockerCompose[], engine: DockerList["engine"] = "ok"): DockerList => ({ engine, context: null, starter: null, composes, others: [], silent: {} });

// compose のキーは作業場所・組の名前・ファイルを改行でつないだもの
const MAIN = "/repo\napp\n/repo/compose.yaml";
const WT = "/wt/login\napp\n/wt/login/compose.yaml";

test("containerRecentRef・containerTargetOf: 改行を含む compose のキーとサービスの名前を id に入れて読み戻す（プロジェクトは自分の欄）", () => {
  const ref = containerRecentRef(3, { compose: MAIN, service: "db" }, null);
  assert.deepEqual(ref, { kind: "container", id: JSON.stringify([MAIN, "db"]), projectId: 3, worktree: null });
  assert.deepEqual(containerTargetOf(ref), { compose: MAIN, service: "db" });
  assert.equal(containerRecentRef(3, { compose: WT, service: "db" }, "/wt/login").worktree, "/wt/login");
  // 読めない id は null（形の違う値・壊れた JSON）
  assert.equal(containerTargetOf({ id: "[1,2]" }), null);
  assert.equal(containerTargetOf({ id: "{" }), null);
});

test("dockerServicesOf: compose の並び → サービスの並び。エンジンが動いていなければ空", () => {
  const l = list([compose(MAIN, ["db", "web"]), compose(WT, ["db"], "/wt/login")]);
  assert.deepEqual(
    dockerServicesOf(l).map((h) => [h.target.compose, h.target.service, h.compose.worktree_path]),
    [
      [MAIN, "db", null],
      [MAIN, "web", null],
      [WT, "db", "/wt/login"],
    ],
  );
  assert.deepEqual(dockerServicesOf(list([compose(MAIN, ["db"])], "stopped")), []);
  assert.deepEqual(dockerServicesOf(null), []);
});

test("findDockerService: 同じ名前のサービスも compose で見分け、もうないものは null", () => {
  const l = list([compose(MAIN, ["db"]), compose(WT, ["db"], "/wt/login")]);
  assert.equal(findDockerService(l, { compose: WT, service: "db" })?.compose.worktree_path, "/wt/login");
  assert.equal(findDockerService(l, { compose: MAIN, service: "cache" }), null);
  assert.equal(findDockerService(undefined, { compose: MAIN, service: "db" }), null);
});

test("dockerServiceMark: 画面の行の目印と最近開いたものの id は同じ値", () => {
  const target = { compose: MAIN, service: "db" };
  assert.equal(containerRecentRef(1, target, null).id, dockerServiceMark(target));
});

test("dockerServiceRequest: compose のキーとサービスの名前で「Docker」の行を指す頼み", () => {
  assert.deepEqual(dockerServiceRequest({ compose: WT, service: "db" }), { kind: "dockerService", compose: WT, service: "db" });
});
