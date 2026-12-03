import assert from "node:assert/strict";
import { test } from "vitest";
import {
  allDockerSections,
  allDockerSelectedText,
  isLiveSelection,
  macCountText,
  outsideLogWhere,
  outsideMark,
  outsideOrigin,
  outsidePorts,
  outsideRemoveMessage,
  outsideStatusText,
  parseAllDockerSelected,
  portOwnerText,
  projectCountText,
  restProjects,
  sumCounts,
  type AllDockerSelection,
} from "./allDockerModel";

test("allDockerSections: Mac 全体と Kickoff の外を上に開いて置き、その下にプロジェクトを渡した順で閉じて並べる。アーカイブと共通は、あればいちばん下に閉じて", () => {
  const projects = [
    { id: 3, name: "app" },
    { id: 1, name: "memo" },
  ];
  const sections = allDockerSections(projects, [{ id: 9, name: "共通" }]);
  assert.deepEqual(
    sections.map((s) => [s.kind, s.foldKey, s.title, s.defaultOpen]),
    [
      ["mac", "mac", "Mac 全体", true],
      ["outside", "outside", "どのプロジェクトにも入らないコンテナ", true],
      ["project", "p3", "app", false],
      ["project", "p1", "memo", false],
      ["rest", "rest", "アーカイブしたプロジェクトと共通", false],
    ],
  );
  assert.deepEqual(sections.at(-1), { kind: "rest", foldKey: "rest", title: "アーカイブしたプロジェクトと共通", defaultOpen: false, projects: [{ id: 9, name: "共通" }] });
  assert.equal(allDockerSections(projects, []).at(-1)?.kind, "project");
});

test("restProjects: 共通とアーカイブしたプロジェクトのうちコンテナのあるものだけ。共通を先に「共通」の名前で、アーカイブしたものは名前の順。数を足す", () => {
  const p = (id: number, name: string, archived: boolean, kind: "common" | null = null) => ({ id, name, kind, archived_at: archived ? "2026-01-01T00:00:00Z" : null });
  const all = [p(1, "app", false), p(2, "zeta", true), p(3, "alpha", true), p(4, "empty", true), p(5, "共通の中の名前", false, "common")];
  const count = (project_id: number, running: number, total: number) => ({ project_id, running, total });
  const counts = [count(1, 1, 1), count(2, 0, 2), count(3, 1, 1), count(5, 2, 3)];
  const rest = restProjects(all, counts);
  assert.deepEqual(rest, [
    { id: 5, name: "共通" },
    { id: 3, name: "alpha" },
    { id: 2, name: "zeta" },
  ]);
  assert.deepEqual(restProjects(all, [count(1, 1, 1)]), []);
  assert.deepEqual(sumCounts(rest.map((r) => r.id), counts), { running: 3, total: 6 });
  assert.equal(projectCountText(sumCounts([2], counts)), "2 個（止まっている）");
});

test("数とポートの文: 動いている数と全部の数、プロジェクトの欄の数、ポートの持ち主（外・名前の分からないプロジェクト）", () => {
  assert.equal(macCountText({ running: 3, total: 7 }), "動いているコンテナ 3 個（全部で 7 個）");
  assert.equal(projectCountText(undefined), "");
  assert.equal(projectCountText({ running: 2, total: 3 }), "2 個動いている");
  assert.equal(projectCountText({ running: 0, total: 3 }), "3 個（止まっている）");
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

test("開いたログの覚え方: compose（どんな文字のキーも・チップ）と外のコンテナを行き来し、形の違う文は読まない", () => {
  const selections: AllDockerSelection[] = [
    { kind: "compose", projectId: 3, compose: "/w/app-wt/feat:compose.yaml|x", chips: ["db"] },
    { kind: "compose", projectId: 3, compose: "k", chips: null },
    { kind: "outside", container: "aaaaaaaaaaaa" },
  ];
  for (const s of selections) assert.deepEqual(parseAllDockerSelected(allDockerSelectedText(s)), s);
  for (const text of ["", "3:5", "{}", "[]", '{"kind":"outside","container":"not-an-id"}', '{"kind":"compose","projectId":"3","compose":"k","chips":null}', '{"kind":"compose","projectId":3,"compose":"","chips":null}', '{"kind":"compose","projectId":3,"compose":"k","chips":[1]}'])
    assert.equal(parseAllDockerSelected(text), null, text);
});

test("開いたログを今も開けるか: compose は持ち主のプロジェクトがあるか、外のコンテナは様子に今もあるか（様子を読む前は開いておく）", () => {
  const has = (id: number) => id === 3;
  assert.equal(isLiveSelection({ kind: "compose", projectId: 3, compose: "k", chips: null }, has, []), true);
  assert.equal(isLiveSelection({ kind: "compose", projectId: 9, compose: "k", chips: null }, has, null), false);
  const outside = { kind: "outside", container: "aaaaaaaaaaaa" } as const;
  assert.equal(isLiveSelection(outside, has, null), true);
  assert.equal(isLiveSelection(outside, has, [{ id: "aaaaaaaaaaaa" }]), true);
  assert.equal(isLiveSelection(outside, has, [{ id: "bbbbbbbbbbbb" }]), false);
});
