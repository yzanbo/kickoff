// 全 Docker の組み立て（純粋な関数）: コンテナの持ち主のプロジェクト（プロジェクトの一覧 buildDockerList と同じ前提）・
// Mac 全体の数とポート・どのプロジェクトにも入らないコンテナ（Kickoff の外）・その操作のコマンド
import type { DockerHostPort, DockerOutsideAction, DockerOutsideContainer, DockerProjectCount } from "@shared/docker/types";
import { DOCKER_OUTSIDE_STARTABLE } from "@shared/docker/types";
import { Invalid } from "@/foundation/core/errors";
import { deepestWorkplace } from "@/foundation/core/workplace/worktrees";
import { toContainer } from "./listing";
import { parsePorts, type RawContainer } from "./parse";

/** プロジェクトの作業場所 1 つ（本体かワークツリー。パスは realpath。全部のプロジェクトの分を並べる） */
export interface ProjectPlace {
  path: string;
  projectId: number;
}

/** Kickoff の外のコンテナ（操作の様子は読むたびに重ねる） */
export type OutsideContainer = Omit<DockerOutsideContainer, "operation" | "failure">;

export interface BuiltOverview {
  running: number;
  total: number;
  ports: DockerHostPort[];
  projects: DockerProjectCount[];
  outside: OutsideContainer[];
}

/**
 * コンテナの持ち主のプロジェクト。プロジェクトの一覧（buildDockerList）と同じく、compose の組の名前と working_dir があり、
 * working_dir がどこかのプロジェクトの作業場所に入るものだけがプロジェクトのもの。入れ子のフォルダでいくつものプロジェクトに入るなら、
 * いちばん深い作業場所のプロジェクト（どのプロジェクトの一覧にも出るので、外かどうかは変わらない）。どこにも入らなければ null（Kickoff の外）
 */
export function ownerOf(c: Pick<RawContainer, "project" | "dir">, places: readonly ProjectPlace[]): number | null {
  if (!c.project || !c.dir) return null;
  return deepestWorkplace(c.dir, places)?.projectId ?? null;
}

const isRunning = (c: Pick<RawContainer, "state">) => c.state === "running";

/** Mac 全体の数・ポート・プロジェクトごとの数と、Kickoff の外のコンテナ（containers の dir は realpath でそろえておく） */
export function buildOverview(containers: readonly RawContainer[], places: readonly ProjectPlace[]): BuiltOverview {
  const counts = new Map<number, DockerProjectCount>();
  const ports: DockerHostPort[] = [];
  const outside: OutsideContainer[] = [];
  for (const c of containers) {
    const owner = ownerOf(c, places);
    if (owner === null) {
      outside.push({ ...toContainer(c), compose_project: c.project, compose_dir: c.project ? c.dir : null, service: c.service });
    } else {
      const count = counts.get(owner) ?? { project_id: owner, running: 0, total: 0 };
      count.total += 1;
      if (isRunning(c)) count.running += 1;
      counts.set(owner, count);
    }
    if (isRunning(c)) for (const p of parsePorts(c.ports)) ports.push({ port: p.host_port, protocol: p.protocol, container_id: c.id, container_name: c.name, project_id: owner });
  }
  return {
    running: containers.filter(isRunning).length,
    total: containers.length,
    ports: ports.sort((a, b) => a.port - b.port || a.container_name.localeCompare(b.container_name)),
    projects: [...counts.values()].sort((a, b) => a.project_id - b.project_id),
    // 動いているもの（止め忘れの見つけ先）を先に、それぞれ名前の順
    outside: outside.sort((a, b) => Number(isRunning(b)) - Number(isRunning(a)) || a.name.localeCompare(b.name)),
  };
}

/** 止める相手になる様子（一時停止・再起動中も止められる） */
const isLive = (c: Pick<RawContainer, "state">) => c.state === "running" || c.state === "paused" || c.state === "restarting";

/**
 * Kickoff の外のコンテナの操作 → docker の引数の並び（流すのは compose のファイルのないルートのフォルダで）。起動は止まったものだけ（compose を通さずコンテナを起こす）。
 * 片付けはコンテナだけを消す（名前付きのボリュームのデータは残すので -v を付けない。動いていれば止めてから消す = 強制終了しない）
 */
export function planOutsideAction(c: Pick<OutsideContainer, "id" | "state">, action: DockerOutsideAction): string[][] {
  switch (action) {
    case "start":
      if (!DOCKER_OUTSIDE_STARTABLE.includes(c.state)) throw new Invalid("止まっているコンテナだけ起動できます");
      return [["start", c.id]];
    case "stop":
      if (!isLive(c)) throw new Invalid("このコンテナは動いていません");
      return [["stop", c.id]];
    case "restart":
      if (!isRunning(c)) throw new Invalid("このコンテナは動いていません");
      return [["restart", c.id]];
    case "remove":
      return isLive(c) ? [["stop", c.id], ["rm", c.id]] : [["rm", c.id]];
  }
}
