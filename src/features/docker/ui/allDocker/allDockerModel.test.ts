import assert from "node:assert/strict";
import { test } from "vitest";
import {
  allDockerSections,
  macCountText,
  outsideLogWhere,
  outsideMark,
  outsideOrigin,
  outsidePorts,
  outsideRemoveMessage,
  outsideStatusText,
  portOwnerText,
  projectCountText,
} from "./allDockerModel";

test("allDockerSections: Mac 全体と Kickoff の外を上に開いて置き、その下にプロジェクトを渡した順で閉じて並べる", () => {
  const sections = allDockerSections([
    { id: 3, name: "app" },
    { id: 1, name: "memo" },
  ]);
  assert.deepEqual(
    sections.map((s) => [s.kind, s.foldKey, s.title, s.defaultOpen]),
    [
      ["mac", "mac", "Mac 全体", true],
      ["outside", "outside", "どのプロジェクトにも入らないコンテナ", true],
      ["project", "p3", "app", false],
      ["project", "p1", "memo", false],
    ],
  );
});

test("数とポートの文: 動いている数と全部の数、プロジェクトの欄の数、ポートの持ち主（外・名前の分からないプロジェクト）", () => {
  assert.equal(macCountText({ running: 3, total: 7 }), "動いているコンテナ 3 個（全部で 7 個）");
  assert.equal(projectCountText(undefined), "");
  assert.equal(projectCountText({ project_id: 1, running: 2, total: 3 }), "2 個動いている");
  assert.equal(projectCountText({ project_id: 1, running: 0, total: 3 }), "3 個（止まっている）");
  const names = new Map([[1, "app"]]);
  assert.equal(portOwnerText({ project_id: 1 }, names), "app");
  assert.equal(portOwnerText({ project_id: null }, names), "Kickoff の外");
  assert.equal(portOwnerText({ project_id: 9 }, names), "ほかのプロジェクト");
});

test("外のコンテナの行: 印と様子の文（プロジェクトのサービスの行と同じ決まり）・作った所（ログを渡す文の頭にも）・ポート", () => {
  const c = (state: "running" | "exited" | "paused" | "created", exit_code: number | null = null, health: "unhealthy" | null = null) => ({ state, exit_code, health });
  assert.deepEqual(
    [c("running"), c("running", null, "unhealthy"), c("exited", 0), c("exited", 137), c("paused"), c("created")].map((x) => [outsideMark(x), outsideStatusText(x)]),
    [
      ["running", "動いている"],
      ["failed", "unhealthy"],
      ["stopped", "止まっている"],
      ["failed", "止まっている（exit 137）"],
      ["paused", "一時停止中"],
      ["created", "未起動"],
    ],
  );
  assert.deepEqual(outsideOrigin({ compose_project: "else", compose_dir: "/w/else" }), { kind: "dir", path: "/w/else" });
  assert.deepEqual(outsideOrigin({ compose_project: "else", compose_dir: null }), { kind: "text", text: "compose（組 else）" });
  assert.deepEqual(outsideOrigin({ compose_project: null, compose_dir: null }), { kind: "text", text: "docker run（compose なし）" });
  assert.equal(outsideLogWhere({ compose_project: "else", compose_dir: "/w/else" }), "Kickoff の外のコンテナ・/w/else");
  assert.equal(outsideLogWhere({ compose_project: null, compose_dir: null }), "Kickoff の外のコンテナ・docker run（compose なし）");
  const port = (host_port: number) => ({ host_ip: "0.0.0.0", host_port, container_port: host_port, protocol: "tcp" });
  assert.deepEqual(outsidePorts({ ports: [port(8080), port(5432), port(8080)] }), [5432, 8080]);
});

test("片付けの確かめの文: どのプロジェクトにも入らないこと・ほかのアプリが作ったかもしれないこと・名前付きのボリュームを消さないこと", () => {
  assert.equal(
    outsideRemoveMessage({ name: "redis-tmp", state: "running" }),
    "コンテナ「redis-tmp」を消します（動いているので、止めてから消します）。\nKickoff のどのプロジェクトにも入らないコンテナです。ほかのアプリや道具が作ったものかもしれません。\n名前付きのボリューム（データ）は消しません。",
  );
  assert.match(outsideRemoveMessage({ name: "x", state: "exited" }), /^コンテナ「x」を消します。\n/);
});
