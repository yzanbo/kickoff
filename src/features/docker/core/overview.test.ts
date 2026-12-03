// 全 Docker の組み立て（持ち主・Mac 全体の数とポート・Kickoff の外のコンテナ・その操作のコマンド）
import assert from "node:assert/strict";
import { test } from "vitest";
import { buildOverview, ownerOf, planOutsideAction } from "./overview";
import type { RawContainer } from "./parse";

const raw = (o: Partial<RawContainer> & Pick<RawContainer, "id" | "name">): RawContainer => ({
  image: "img",
  state: "running",
  status: "Up 1 hour",
  ports: "",
  project: null,
  service: null,
  dir: null,
  files: [],
  oneoff: false,
  number: 1,
  hash: null,
  ...o,
});

const places = [
  { path: "/w/app", projectId: 1 },
  { path: "/w/app-wt/feat", projectId: 1 },
  { path: "/w/app/packages/sub", projectId: 2 },
];

test("ownerOf: プロジェクトの一覧と同じく、組の名前と working_dir があり作業場所に入るものだけ。入れ子はいちばん深いプロジェクト", () => {
  assert.equal(ownerOf({ project: "app", dir: "/w/app" }, places), 1);
  assert.equal(ownerOf({ project: "app", dir: "/w/app-wt/feat/docker" }, places), 1);
  assert.equal(ownerOf({ project: "sub", dir: "/w/app/packages/sub" }, places), 2);
  // 似た名前のフォルダ（/w/app2）は入らない
  assert.equal(ownerOf({ project: "x", dir: "/w/app2" }, places), null);
  // compose なしで作ったもの（docker run）は、フォルダによらず外
  assert.equal(ownerOf({ project: null, dir: null }, places), null);
  assert.equal(ownerOf({ project: "y", dir: null }, places), null);
});

test("buildOverview: 動いている数・Mac に出すポート（持ち主つき・番号の順）・プロジェクトごとの数・外のコンテナ（動いているものが先）", () => {
  const built = buildOverview(
    [
      raw({ id: "a1", name: "app-db-1", project: "app", dir: "/w/app", ports: "0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp" }),
      raw({ id: "a2", name: "app-web-1", project: "app", dir: "/w/app", state: "exited", status: "Exited (0) 1 hour ago" }),
      raw({ id: "o1", name: "zeta", state: "exited", status: "Exited (1) 2 hours ago" }),
      raw({ id: "o2", name: "redis-tmp", ports: "127.0.0.1:6379->6379/tcp" }),
      raw({ id: "o3", name: "else-api-1", project: "else", service: "api", dir: "/elsewhere/else" }),
    ],
    places,
  );
  assert.equal(built.running, 3);
  assert.equal(built.total, 5);
  assert.deepEqual(
    built.ports.map((p) => [p.port, p.container_name, p.project_id]),
    [
      [5432, "app-db-1", 1],
      [6379, "redis-tmp", null],
    ],
  );
  assert.deepEqual(built.projects, [{ project_id: 1, running: 1, total: 2 }]);
  assert.deepEqual(
    built.outside.map((c) => [c.name, c.state, c.compose_project, c.compose_dir, c.service, c.exit_code]),
    [
      ["else-api-1", "running", "else", "/elsewhere/else", "api", null],
      ["redis-tmp", "running", null, null, null, null],
      ["zeta", "exited", null, null, null, 1],
    ],
  );
});

test("planOutsideAction: 起動・止める・再起動はコンテナの ID で。片付けは動いていれば止めてから消し、-v を付けない（名前付きのボリュームは残す）", () => {
  assert.deepEqual(planOutsideAction({ id: "c1", state: "exited" }, "start"), [["start", "c1"]]);
  assert.deepEqual(planOutsideAction({ id: "c1", state: "created" }, "start"), [["start", "c1"]]);
  for (const state of ["running", "paused", "restarting", "dead"] as const) assert.throws(() => planOutsideAction({ id: "c1", state }, "start"), /止まっているコンテナだけ/);
  assert.deepEqual(planOutsideAction({ id: "c1", state: "running" }, "stop"), [["stop", "c1"]]);
  assert.deepEqual(planOutsideAction({ id: "c1", state: "paused" }, "stop"), [["stop", "c1"]]);
  assert.deepEqual(planOutsideAction({ id: "c1", state: "running" }, "restart"), [["restart", "c1"]]);
  assert.deepEqual(planOutsideAction({ id: "c1", state: "running" }, "remove"), [["stop", "c1"], ["rm", "c1"]]);
  assert.deepEqual(planOutsideAction({ id: "c1", state: "exited" }, "remove"), [["rm", "c1"]]);
  assert.throws(() => planOutsideAction({ id: "c1", state: "exited" }, "stop"), /動いていません/);
  assert.throws(() => planOutsideAction({ id: "c1", state: "paused" }, "restart"), /動いていません/);
});
