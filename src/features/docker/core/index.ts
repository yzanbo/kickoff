// Docker の機能のコアの入口（ほかの機能はここだけを読む）
import type { Project } from "@shared/projects/types";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { GuardApi } from "@/features/guard/core/index";
import type { PaletteApi } from "@/features/palette/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import { DockerCli } from "./cli";
import { ComposeConfigCache, composeReader, type ComposeReader } from "./compose";
import type { DockerEngineStarters } from "./engine";
import { dockerFacts, dockerRuleSource } from "./facts";
import type { DockerGuardFacts } from "./guard/dockerGuard";
import { DockerLister, type DockerDbSource } from "./list";
import { DockerOperations } from "./operations";
import { DockerOutside } from "./outside";
import { dockerAiItems } from "./paletteItems";
import { DockerPorts, type PortProbe } from "./ports";
import { allDockerRoutes } from "./routes/allDocker";
import { dockerRoutes } from "./routes/docker";
import { DockerWatch } from "./watch";

export type { ComposeReader } from "./compose";
export type { DockerDbSource } from "./list";

/** ほかの機能が読む Docker の API */
export interface DockerApi {
  /** 「DB で開く」の材料（compose に聞いた設定とポート）。案にするのは database */
  dbCandidate(project: Project, composeKey: string, service: string): Promise<DockerDbSource>;
  /** compose の API（ワークツリーの実行環境と後始末） */
  compose: ComposeReader;
  /** 待っているソケット（ワークツリーの実行環境が空いている範囲を選ぶ） */
  portProbe: Pick<PortProbe, "listeningSockets">;
  /** AI の Docker の守りが見る様子（作業場所 cwd のチャット） */
  facts(project: Project, cwd: string): DockerGuardFacts;
}

/** Docker の中の 4 つ（読み・操作・全 Docker の読みと操作・見ている間の流れ。ルートとテストが使う） */
export interface DockerParts {
  lister: DockerLister;
  operations: DockerOperations;
  outside: DockerOutside;
  watch: DockerWatch;
}

export interface DockerEnv {
  /** macOS の Docker のエンジンの起こし方 */
  engine: DockerEngineStarters;
  /** docker のコマンド（テストは偽の docker。省けば本物） */
  cli?: DockerCli;
  /** 静かなぶつかりを調べる関数（テストは偽の lsof・brew。省けば本物） */
  portProbe?: PortProbe;
}

/** Docker の画面と全 Docker（docker events は見ている画面があるときだけ動かす。チャットの AI の Docker の守りも、これで相手を引く） */
export function createDocker(k: Kernel, deps: { projects: Pick<ProjectsApi, "param" | "store">; guard: Pick<GuardApi, "addRuleSource">; palette: Pick<PaletteApi, "addAiItems"> }, env: DockerEnv): CoreFeature<DockerApi & { parts: DockerParts }> {
  const cli = env.cli ?? new DockerCli();
  const ports = new DockerPorts(k.platform.listeningSockets);
  if (env.portProbe) ports.probe = env.portProbe;
  const configs = new ComposeConfigCache(cli);
  const lister = new DockerLister(cli, configs, ports, env.engine);
  // 変わったら覚えた一覧のもとを捨ててから知らせる（画面が取り直す）。プロジェクトのコンテナが変わると全 Docker の数・ポートも変わるので、そちらの覚えも捨てる
  const changedOutside = () => {
    outside.invalidate();
    k.bus.publish({ type: "docker_changed", project_id: null });
  };
  const changed = (projectId: number) => {
    lister.invalidate(projectId);
    outside.invalidate();
    k.bus.publish({ type: "docker_changed", project_id: projectId });
  };
  const outside = new DockerOutside(lister, () => deps.projects.store.list(), changedOutside);
  const operations = new DockerOperations(lister, ports, changed);
  const watch = new DockerWatch(lister, outside, (keys) => keys.forEach((key) => (key === null ? changedOutside() : changed(key))), k.clock);
  const facts = (project: Project, cwd: string) => dockerFacts(lister, project, cwd);
  // ほかの作業場所・プロジェクトの Docker の守りを登録する
  deps.guard.addRuleSource(dockerRuleSource(facts));
  // AI の探すツール・画面を開くツールに、画面のサービスを渡す
  deps.palette.addAiItems(dockerAiItems({ list: (project) => lister.list(project), project: (id) => deps.projects.store.get(id) }));
  const api = {
    dbCandidate: (project: Project, composeKey: string, service: string) => lister.dbSource(project, composeKey, service),
    compose: composeReader(configs, cli),
    portProbe: { listeningSockets: () => ports.probe.listeningSockets() },
    facts,
    parts: { lister, operations, outside, watch },
  };
  const routes = [dockerRoutes({ projectParam: deps.projects.param, parts: api.parts, bus: k.bus, clock: k.clock }), allDockerRoutes({ parts: api.parts, bus: k.bus, clock: k.clock })];
  return { name: "docker", api, routes, stop: () => watch.close() };
}
