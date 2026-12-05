// 全 Docker の API（Mac 全体の様子と Kickoff の外のコンテナ。偽の docker を PATH の代わりに渡す）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { DockerOverview } from "@shared/docker/types";
import { psOutput, type FakeDockerRule } from "@/foundation/core/testing/fakeDocker";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";
import { until } from "@/app/core/testing/testCore";

type S = ReturnType<typeof setup>;

/** Kickoff の外のコンテナ（compose なしで作ったもの）と、プロジェクトのコンテナ（psOutput は state を足さないと exited） */
const OUT = "aaaaaaaaaaaa";
const MINE = "bbbbbbbbbbbb";

function withContainers(s: S, extra: FakeDockerRule[] = []) {
  s.dockerFake.set([
    ...extra,
    {
      match: "ps -a",
      stdout: psOutput([
        { id: MINE, name: "app-db-1", state: "running", project: "app", service: "db", dir: s.project.repo_path, ports: "0.0.0.0:5432->5432/tcp" },
        { id: OUT, name: "redis-tmp", state: "running", ports: "127.0.0.1:6379->6379/tcp" },
      ]),
    },
  ]);
}

const overview = async (s: S): Promise<DockerOverview> => (await s.api("GET /api/docker", {})).body;
const act = (s: S, action: "start" | "stop" | "restart" | "remove" | "dismiss", container = OUT) => s.api("POST /api/docker/actions", { body: { action, container } });
/** 外のコンテナに動いている操作がなくなるまで待つ */
const untilIdle = (s: S) => until(async () => (await overview(s)).outside.every((c) => c.operation === null));
/** 操作で流したコマンド（読みの version・context・ps を除く） */
const ran = (s: S) =>
  s.dockerFake
    .calls()
    .filter((x) => !["version", "context", "ps"].includes(x.args[0]))
    .map((x) => `${x.cwd} ${x.args.join(" ")}`);

test("全 Docker: docker が入っていない・エンジンが止まっている（起こすボタンも）", async () => {
  const s = setup({ features: ["docker"] });
  s.dockerFake.missing = true;
  assert.equal((await overview(s)).engine, "missing");
  s.dockerFake.missing = false;
  s.dockerFake.set([{ match: "version", code: 1, stderr: "Cannot connect to the Docker daemon" }]);
  const stopped = await overview(s);
  assert.equal(stopped.engine, "stopped");
  assert.deepEqual(stopped.starter, { kind: "open", app: "OrbStack", label: "OrbStack を開く" });
  assert.deepEqual(stopped.outside, []);
});

test("全 Docker: Mac 全体の数とポート（持ち主つき）、プロジェクトごとの数、どのプロジェクトの作業場所にも入らないコンテナ", async () => {
  const s = setup({ features: ["docker"] });
  const other = s.store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  s.dockerFake.set([
    {
      match: "ps -a",
      stdout: psOutput([
        { id: MINE, name: "app-db-1", state: "running", project: "app", service: "db", dir: s.project.repo_path, ports: "0.0.0.0:5432->5432/tcp" },
        { id: "cccccccccccc", name: "q-web-1", project: "q", service: "web", dir: other.repo_path, state: "exited", status: "Exited (0) 1 hour ago" },
        { id: OUT, name: "redis-tmp", state: "running", ports: "127.0.0.1:6379->6379/tcp" },
        { id: "dddddddddddd", name: "else-api-1", project: "else", service: "api", dir: "/somewhere/else", state: "exited", status: "Exited (137) 2 hours ago" },
      ]),
    },
  ]);
  const o = await overview(s);
  assert.equal(o.engine, "ok");
  assert.equal(o.running, 2);
  assert.equal(o.total, 4);
  assert.deepEqual(
    o.ports.map((p) => [p.port, p.container_name, p.project_id]),
    [
      [5432, "app-db-1", s.project.id],
      [6379, "redis-tmp", null],
    ],
  );
  assert.deepEqual(o.projects, [
    { project_id: s.project.id, running: 1, total: 1 },
    { project_id: other.id, running: 0, total: 1 },
  ]);
  assert.deepEqual(
    o.outside.map((c) => [c.name, c.compose_project, c.compose_dir, c.exit_code, c.operation, c.failure]),
    [
      ["redis-tmp", null, null, null, null, null],
      ["else-api-1", "else", "/somewhere/else", 137, null, null],
    ],
  );
});

test("全 Docker: アーカイブしたプロジェクトと共通のコンテナは外に入れず、そのプロジェクトの数に入れる（画面はいちばん下の欄に出す）。プロジェクトの一覧のルートで compose ごと読める", async () => {
  const s = setup({ features: ["docker"] });
  const archived = s.store.projects.create({ name: "old", repo_path: tempDir(), provider: "claude" });
  s.store.projects.update(archived.id, { archived_at: "2026-01-01T00:00:00.000Z" });
  const common = s.store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  s.dockerFake.set([
    {
      match: "ps -a",
      stdout: psOutput([
        { id: "cccccccccccc", name: "old-web-1", state: "running", project: "old", service: "web", dir: archived.repo_path },
        { id: "dddddddddddd", name: "tmp-db-1", project: "tmp", service: "db", dir: common.repo_path, state: "exited", status: "Exited (0) 1 minute ago" },
      ]),
    },
  ]);
  const o = await overview(s);
  assert.deepEqual(o.outside, []);
  assert.deepEqual(o.projects, [
    { project_id: archived.id, running: 1, total: 1 },
    { project_id: common.id, running: 0, total: 1 },
  ]);
  for (const [project, service] of [
    [archived, "web"],
    [common, "db"],
  ] as const) {
    const list = (await s.api("GET /api/projects/:projectId/docker", { params: { projectId: project.id } })).body;
    assert.equal(list.engine, "ok");
    assert.deepEqual(list.composes.flatMap((c) => c.services.map((x) => x.name)), [service]);
  }
});

test("全 Docker: 外のコンテナの停止・片付けはコンテナの ID で / から流し、片付けは止めてから rm（-v なし）", async () => {
  const s = setup({ features: ["docker"] });
  withContainers(s);
  s.dockerFake.clearCalls();
  const res = await act(s, "stop");
  assert.equal(res.status, 202);
  // 始めたあとの様子を返す（画面がそのまま出す）
  assert.equal((res.body as DockerOverview).outside[0].id, OUT);
  await untilIdle(s);
  assert.equal((await act(s, "remove")).status, 202);
  await untilIdle(s);
  assert.deepEqual(ran(s), [`/ stop ${OUT}`, `/ stop ${OUT}`, `/ rm ${OUT}`]);
});

test("全 Docker: 止まっている外のコンテナはコンテナの ID で / から docker start し、動いているものの起動は 400", async () => {
  const s = setup({ features: ["docker"] });
  withContainers(s);
  assert.equal((await act(s, "start")).status, 400);
  s.dockerFake.set([{ match: "ps -a", stdout: psOutput([{ id: OUT, name: "redis-tmp", state: "exited", status: "Exited (0) 1 minute ago" }]) }]);
  await until(async () => (await overview(s)).outside[0]?.state === "exited", 5000);
  s.dockerFake.clearCalls();
  const res = await act(s, "start");
  assert.equal(res.status, 202);
  await untilIdle(s);
  assert.deepEqual(ran(s), [`/ start ${OUT}`]);
});

test("全 Docker: プロジェクトのコンテナは 404・動いていないものの停止は 400・同じコンテナに同時に 2 つ届いたら 2 つ目は 409", async () => {
  const s = setup({ features: ["docker"] });
  withContainers(s);
  assert.equal((await act(s, "stop", MINE)).status, 404);
  assert.equal((await act(s, "stop", "eeeeeeeeeeee")).status, 404);
  assert.equal((await s.call("POST", "/api/docker/actions", { action: "stop", container: "not-an-id" })).status, 400);
  // 1 つ目が様子を取り直している間（docker を何度か呼ぶ）に 2 つ目が届く
  const both = await Promise.all([act(s, "restart"), s.call("POST", "/api/docker/actions", { action: "restart", container: OUT })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [202, 409]);
  await untilIdle(s);
  assert.equal(ran(s).filter((x) => x.includes("restart")).length, 1, "restart は 1 回だけ流れる");
  s.dockerFake.set([{ match: "ps -a", stdout: psOutput([{ id: OUT, name: "redis-tmp", state: "exited", status: "Exited (0) 1 minute ago" }]) }]);
  await until(async () => (await overview(s)).outside[0]?.state === "exited", 5000);
  assert.equal((await act(s, "stop")).status, 400);
});

test("全 Docker: 失敗は標準エラーの最後の行と流したコマンドを残し、［×］で閉じる。操作は docker_changed（project_id: null）で知らせる", async () => {
  const s = setup({ features: ["docker"] });
  const events: BusEvent[] = [];
  s.bus.subscribe((e) => void events.push(e));
  withContainers(s, [{ match: `rm ${OUT}`, code: 1, stderr: "Error response from daemon: removal in progress\n" }]);
  await act(s, "remove");
  await untilIdle(s);
  const failure = (await overview(s)).outside[0].failure;
  assert.match(failure?.message ?? "", /removal in progress/);
  assert.equal(failure?.command, `docker rm ${OUT}`);
  assert.equal(failure?.action, "remove");
  assert.equal((await act(s, "dismiss")).status, 204);
  assert.equal((await overview(s)).outside[0].failure, null);
  assert.ok(events.some((e) => e.type === "docker_changed" && e.project_id === null));
  assert.ok(!events.some((e) => e.type === "docker_changed" && e.project_id === s.project.id));
});

test("全 Docker: 見ていますで docker events を立てる。ログは外のコンテナだけ（行の頭の名前はコンテナの名前。プロジェクトのコンテナは空・さかのぼりは 404）", async () => {
  const s = setup({ features: ["docker"] });
  withContainers(s, [{ match: "logs --timestamps --until", stdout: "2026-11-13T01:00:00Z a\n2026-11-13T01:00:05Z same\n" }]);
  assert.equal((await s.api("POST /api/docker/watch")).body.engine, "ok");
  await until(() => s.dockerFake.calls().some((x) => x.args[0] === "events"));
  assert.deepEqual(await s.docker.parts.outside.logSources(OUT), [{ container: OUT, service: "redis-tmp", label: "redis-tmp", running: true, exit_code: null }]);
  assert.deepEqual(await s.docker.parts.outside.logSources(MINE), []);
  const url = (container: string) => `/api/docker/logs/before?container=${container}&until=2026-11-13T01:00:05.000000000Z`;
  const res = await s.call("GET", url(OUT));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.lines, [{ ts: "2026-11-13T01:00:00.000000000Z", text: "a" }]);
  assert.equal((await s.call("GET", url(MINE))).status, 404);
});
