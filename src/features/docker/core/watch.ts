// Docker の画面を見ている間の流れ: docker events（見ている画面があるときだけ。events.ts）と、ログの画面のセッション（logs.ts）。全 Docker も同じ
import type { DockerList, DockerLogEvent, DockerOverview } from "@shared/docker/types";
import type { Project } from "@shared/projects/types";
import type { Clock } from "@/foundation/core/clock";
import { DockerEvents, type DockerWatchKey } from "./events";
import type { DockerLister } from "./list";
import { DockerLogSession } from "./logs";
import type { DockerOutside } from "./outside";

export class DockerWatch {
  private readonly events: DockerEvents;

  constructor(
    private readonly lister: DockerLister,
    private readonly outside: DockerOutside,
    /** docker events が変化を知らせたとき（見ている画面へ） */
    changed: (keys: DockerWatchKey[]) => void,
    clock: Clock,
  ) {
    this.events = new DockerEvents(lister.cli, changed, { clock });
  }

  /** 見ています（画面が 20 秒ごとに送る）。docker events を立て、今の一覧を返す */
  async watch(project: Project): Promise<DockerList> {
    const list = await this.lister.list(project);
    this.events.lease(project.id);
    return list;
  }

  /** 全 Docker を見ています（画面が 20 秒ごとに送る）。docker events を立て、今の様子を返す */
  async watchAll(): Promise<DockerOverview> {
    const overview = await this.outside.overview();
    this.events.lease(null);
    return overview;
  }

  /** 全 Docker の Kickoff の外のコンテナ 1 つのログの画面 */
  outsideLogSession(container: string, send: (event: DockerLogEvent) => void): DockerLogSession {
    return new DockerLogSession(this.lister.cli, () => this.outside.logSources(container), send);
  }

  /** ログの画面（compose のコンテナごとの docker logs を 1 本にまとめる） */
  logSession(project: Project, composeKey: string, send: (event: DockerLogEvent) => void): DockerLogSession {
    return new DockerLogSession(this.lister.cli, () => this.lister.logSources(project, composeKey), send);
  }

  /** コアを閉じるとき（流しているものは stopAllStreams が止める） */
  close() {
    this.events.stop();
  }
}
