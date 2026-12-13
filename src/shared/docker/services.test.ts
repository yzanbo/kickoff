import assert from "node:assert/strict";
import { test } from "vitest";
import { dockerServicesIn } from "./services";
import type { DockerCompose, DockerList, DockerServiceInfo } from "./types";

const svc = (name: string): DockerServiceInfo => ({ name, image: "postgres", profiles: [], published: [], containers: [], oneoffs: [], mark: "none", running: 0, db_kind: null });
const compose = (key: string, services: string[]): DockerCompose => ({
  key,
  worktree_path: null,
  branch: null,
  file: "compose.yaml",
  project_name: key,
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

test("dockerServicesIn: compose の並び → サービスの並びで、入っている compose と組にする。一覧がない・エンジンが動いていなければ空", () => {
  const services = dockerServicesIn(list([compose("app", ["db", "web"]), compose("tools", ["db"])]));
  assert.deepEqual(
    services.map((s) => [s.compose.key, s.service.name]),
    [
      ["app", "db"],
      ["app", "web"],
      ["tools", "db"],
    ],
  );
  assert.deepEqual(dockerServicesIn(list([compose("app", ["db"])], "stopped")), []);
  assert.deepEqual(dockerServicesIn(null), []);
  assert.deepEqual(dockerServicesIn(undefined), []);
});
