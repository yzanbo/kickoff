// Git の機能のコアの入口（ほかの機能はここだけを読む。中身は分けてある: 状態 status・変更 changes・履歴 history・ブランチ branches・プッシュ push・操作の順番 repoLock）
import type { GitStatus } from "@shared/git/types";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { gitCommonDir } from "@/foundation/core/workplace/reads";
import type { ChatApi } from "@/features/chat/core/index";
import type { PaletteApi } from "@/features/palette/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import { createCommitSearch } from "./commitSearch";
import { pullBranch } from "./changes";
import { branchAiItems } from "./paletteItems";
import { publishBranch, type PublishOptions } from "./push";
import { registerResetTrash } from "./resetTrash";
import { createRepoLock, type RepoLockKind } from "./repoLock";
import { gitRoutes } from "./routes/git";
import { gitStatus } from "./status";
import { gitOpenToolGroup } from "./tools";

export { gitRefs } from "./history";
export { pushDestinationSchema } from "./push";
export { restoreBranchName } from "./resetTrash";
export { dropTrashRefs, saveBranchRef, trashRef } from "./trashRefs";

/** 自動のフェッチの間を空ける時間（前の自動のフェッチからこれだけ経っていなければ飛ばす） */
const AUTO_FETCH_MIN_MS = 60_000;

/** 手元のブランチの名前を変えたあとに呼ぶもの（dir は操作した作業場所。投げない） */
export type BranchRenamed = (dir: string, from: string, to: string) => Promise<void>;

/** ほかの機能が使う Git の API（dir は作業場所のフォルダ） */
export interface GitApi {
  status(dir: string): Promise<GitStatus>;
  /** PR を作る前に、branch の手元のコミットをリモートの同じ名前のブランチへ届ける（追いかけ先の名前がずれていれば、送り先の指定がないと断る） */
  publishBranch(dir: string, branch: string, opts: PublishOptions): Promise<void>;
  /** いまのブランチを最新にする（git pull --ff-only。画面の「プル」と同じく、利用者の操作の順番の鍵の中で） */
  pull(dir: string): Promise<void>;
  /** リポジトリの操作の順番の鍵の中で run を動かす（user はフェッチの途中ならその終わりを待つ） */
  withRepoLock<T>(dir: string, kind: RepoLockKind, run: () => Promise<T>): Promise<T>;
  /** Kickoff の画面でブランチの名前を変えたあとに呼ぶものを足す（worktrees が、新しいブランチの元の記録を書き直す。鍵の中で順に待つ） */
  onBranchRenamed(fn: BranchRenamed): void;
}

/** 作業場所の Git（状態・変更・コミット・履歴・ブランチのルート。ブランチの PR は github の prRoutes.ts） */
export function createGit(k: Kernel, deps: { projects: Pick<ProjectsApi, "param" | "store">; chat: Pick<ChatApi, "store" | "moveBases">; trash: TrashApi; palette: Pick<PaletteApi<unknown>, "addAiItems"> }): CoreFeature<GitApi> {
  const lock = createRepoLock(k.clock, { autoFetchMinMs: AUTO_FETCH_MIN_MS });
  // 鍵は共通の .git（Git でなければ、そのフォルダ）
  const keyOf = (dir: string) => gitCommonDir(dir).catch(() => dir);
  const renamed: BranchRenamed[] = [];
  const api: GitApi = {
    status: gitStatus,
    publishBranch: (dir, branch, opts) => publishBranch(dir, k.workplace.git, branch, opts),
    withRepoLock: async (dir, kind, run) => lock.run(await keyOf(dir), kind, run),
    pull: (dir) => api.withRepoLock(dir, "user", () => pullBranch(dir, k.workplace.git)),
    onBranchRenamed: (fn) => void renamed.push(fn),
  };
  const branchRenamed: BranchRenamed = async (dir, from, to) => {
    for (const fn of renamed) await fn(dir, from, to);
  };
  // リセットで外れたコミットをゴミ箱から戻す（ブランチを作り直す）
  registerResetTrash(deps.trash, { projects: deps.projects.store, withRepoLock: (dir, run) => api.withRepoLock(dir, "user", run) });
  // AI の画面を開くツールに、「履歴」のブランチを渡す
  deps.palette.addAiItems(branchAiItems());
  /** 自動のフェッチ（間がない・フェッチの途中・利用者の操作中なら飛ばす。失敗は知らせない） */
  const autoFetch = async (dir: string, run: () => Promise<void>) => {
    const key = await keyOf(dir);
    if (lock.shouldAutoFetch(key)) await lock.run(key, "fetch", run).catch(() => undefined);
  };
  const commitSearch = createCommitSearch(k.clock);
  return {
    name: "git",
    api,
    routes: [gitRoutes({ remoteGit: k.workplace.git, projectParam: deps.projects.param, withRepoLock: api.withRepoLock, branchRenamed, moveBases: deps.chat.moveBases, autoFetch, trash: deps.trash, commitSearch })],
    aiTools: [gitOpenToolGroup({ store: deps.chat.store, publish: (e) => k.bus.publish(e) })],
    stop: () => commitSearch.clear(),
  };
}
