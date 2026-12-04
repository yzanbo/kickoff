// 全 Docker の読みと操作: Mac 全体の様子（エンジン・数・ポート）と、どのプロジェクトにも入らないコンテナ（Kickoff の外）の一覧・操作・ログ。
// 持ち主は全部のプロジェクト（アーカイブ・共通も Kickoff のもの）の作業場所で決める（overview.ts）。様子のもとは同時の頼みを 1 回にまとめ、
// 1 秒だけ覚える（操作の前後・docker events の変化で捨てる。エンジンが使えないときは覚えない）
import type { DockerLogLine, DockerLogSource, DockerOutsideActionBody, DockerOutsideFailure, DockerOutsideOperation, DockerOverview } from "@shared/docker/types";
import type { Project } from "@shared/projects/types";
import { Conflict, NotFound } from "@/foundation/core/errors";
import { commandMessage } from "@/foundation/core/system/exec";
import { ttlCache } from "@/foundation/core/system/ttlCache";
import { limiter } from "@/foundation/core/system/limiter";
import { shellWord } from "./cli";
import { requireEngineOk, type DockerLister } from "./list";
import { readLogBefore } from "./logs";
import { buildOverview, planOutsideAction, type BuiltOverview, type ProjectPlace } from "./overview";

/** 様子のもとを覚える時間（操作の確かめと SSE の取り直しが続けて読むのを 1 回にする） */
const OVERVIEW_TTL_MS = 1_000;
/** 失敗の文に残す標準エラーの行数（プロジェクトの操作と同じ） */
const FAILURE_LINES = 8;
/** 操作を流すフォルダ（compose のファイルのない所。プロジェクトの停止・片付けと同じ） */
const NO_FILE_DIR = "/";
/** 作業場所の一覧（プロジェクトごとに git を流す）を同時に読む数（全部のプロジェクトを docker の変化のたびに読むので、一度に起こさない） */
const PLACES_PARALLEL = 4;

type Base = Pick<DockerOverview, "engine" | "context" | "starter"> & BuiltOverview;

const tail = (s: string) => s.split("\n").filter(Boolean).slice(-FAILURE_LINES).join("\n").trim() || "失敗しました";

export class DockerOutside {
  private readonly cache = ttlCache<"all", Base>({ ms: OVERVIEW_TTL_MS, max: 1 });
  /** コンテナの ID ごとの動いている操作 */
  private readonly running = new Map<string, DockerOutsideOperation>();
  /** 調べてから始めるまでの間の予約（プロジェクトの操作と同じく、取り直す間に 2 つ目が届いてもすり抜けないように） */
  private readonly reserved = new Set<string>();
  private readonly failures = new Map<string, DockerOutsideFailure>();
  /** 作業場所の一覧を読む関数（読み直しが重なっても、同時に流す数はこの 1 つの関数で絞る） */
  private readonly readLimit = limiter(PLACES_PARALLEL);

  constructor(
    private readonly lister: DockerLister,
    /** Kickoff の全部のプロジェクト（ゴミ箱に入れたものは除く） */
    private readonly projects: () => readonly Project[],
    /** 変わったことを知らせる（覚えた様子を捨ててから docker_changed の project_id: null） */
    private readonly changed: () => void,
  ) {}

  /** 覚えた様子を捨てる（操作を始めた・終えた・docker events が変化を知らせた・プロジェクトの操作） */
  invalidate() {
    this.cache.invalidate();
  }

  /** Mac 全体の様子と Kickoff の外のコンテナ（いまの操作の様子と残した失敗を重ねる） */
  async overview(): Promise<DockerOverview> {
    const base = await this.cache.getOrLoad("all", () => this.load());
    // エンジンが使えないときは覚えない（起こしたらすぐ分かるように）
    if (base.engine !== "ok") this.cache.invalidate();
    // なくなった（片付けた・プロジェクトのものになった）コンテナの失敗は、もう出す所がないので捨てる
    const ids = new Set(base.outside.map((c) => c.id));
    for (const id of this.failures.keys()) if (!ids.has(id)) this.failures.delete(id);
    return { ...base, outside: base.outside.map((c) => ({ ...c, operation: this.running.get(c.id) ?? null, failure: this.failures.get(c.id) ?? null })) };
  }

  /** 操作（待たずに始め、様子は docker_changed で知らせる）。同じコンテナの 2 つ目は 409、Kickoff の外でないコンテナは 404 */
  async act(body: DockerOutsideActionBody): Promise<void> {
    if (body.action === "dismiss") {
      this.failures.delete(body.container);
      this.changed();
      return;
    }
    if (this.running.has(body.container) || this.reserved.has(body.container)) throw new Conflict("このコンテナではほかの操作が動いています。終わってからもう一度押してください");
    this.reserved.add(body.container);
    try {
      const view = await this.overview();
      requireEngineOk(view.engine);
      const target = view.outside.find((c) => c.id === body.container);
      if (!target) throw new NotFound("このコンテナはもうないか、Kickoff のプロジェクトのものです。一覧を取り直してください");
      const steps = planOutsideAction(target, body.action);
      this.failures.delete(target.id);
      const op: DockerOutsideOperation = { action: body.action, started_at: new Date().toISOString() };
      this.running.set(target.id, op);
      this.changed();
      void this.run(target.id, op, steps);
    } finally {
      this.reserved.delete(body.container);
    }
  }

  /** ログの画面のコンテナ（Kickoff の外のものだけ。なくなった・プロジェクトのものになったら空） */
  async logSources(container: string): Promise<DockerLogSource[]> {
    const c = (await this.overview()).outside.find((x) => x.id === container);
    return c ? [{ container: c.id, service: c.name, label: c.name, running: c.state === "running" || c.state === "restarting", exit_code: c.exit_code }] : [];
  }

  /** ログの「さらに前を読む」: until より前の 500 行（Kickoff の外のコンテナだけ） */
  async logsBefore(container: string, until: string): Promise<DockerLogLine[]> {
    if (!(await this.logSources(container)).length) throw new NotFound("Kickoff の外のコンテナではありません");
    return readLogBefore(this.lister.cli, container, until);
  }

  private async run(id: string, op: DockerOutsideOperation, steps: string[][]) {
    let failure: DockerOutsideFailure | null = null;
    for (const args of steps) {
      try {
        await this.lister.cli.run(args, { cwd: NO_FILE_DIR, timeout: 120_000 });
      } catch (e) {
        failure = { action: op.action, message: tail(commandMessage(e)), command: `docker ${args.map(shellWord).join(" ")}`, at: new Date().toISOString() };
        break;
      }
    }
    this.running.delete(id);
    if (failure) this.failures.set(id, failure);
    this.changed();
  }

  private async load(): Promise<Base> {
    const cli = this.lister.cli;
    const empty = { running: 0, total: 0, ports: [], projects: [], outside: [] };
    if (!cli.bin()) return { engine: "missing", context: null, starter: null, ...empty };
    const [up, context] = await Promise.all([cli.engineUp(), cli.context()]);
    const starter = this.lister.engine.starterOf(context);
    if (!up) return { engine: "stopped", context, starter, ...empty };
    const [places, containers] = await Promise.all([this.places(), this.lister.containers({ timeoutMs: 10_000 })]);
    return { engine: "ok", context, starter, ...buildOverview(containers, places) };
  }

  /** 全部のプロジェクトの作業場所（git worktree list はリポジトリごとに 1 秒覚えたものを使う） */
  private async places(): Promise<ProjectPlace[]> {
    const lists = await Promise.all(this.projects().map(async (p) => (await this.readLimit(() => this.lister.workplaces(p))).map((w) => ({ path: w.path, projectId: p.id }))));
    return lists.flat();
  }
}
