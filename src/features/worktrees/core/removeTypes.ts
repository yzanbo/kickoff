// ワークツリーを消す手順（remove.ts）に渡すもの・返すものの型
import type { FolderState, GitWorktree } from "@shared/foundation/workplace";
import type { RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import type { ChatRunPort, ChatStoreDeps, MoveBases, WorkplaceHold } from "@/features/chat/core/index";
import type { ComposeReader } from "@/features/docker/core/index";
import type { GitApi } from "@/features/git/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { RunningTerminalsPort, WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import type { WorktreeCleanups } from "./cleanup";
import type { CleanupStepDeps } from "./cleanupSteps";
import type { WorktreeStores } from "./db/stores";
import type { WorktreeEnvService } from "./env/service";
import type { WorktreeEvents } from "./events";
import type { MergeCheck } from "./inspect";
import type { RemoteBranches } from "./remoteBranches";
import type { FinishOutcome } from "./report";

/** 消し方（画面の「消す」の選択と、AI の後始末の決まった選び方） */
export interface FinishOptions {
  /** コミットしていない変更がある・あるか分からないときも消す（変更はフォルダごとゴミ箱へ移る） */
  force: boolean;
  /** 頼んだ人に見せたフォルダの様子（消す直前に違っていれば断る。見せていなければ省く） */
  folder?: FolderState;
  /** 頼んだ人に見せたブランチと先（消す直前に違っていれば断る。先を見せていなければ tip を、どちらも見せていなければ seen を省く） */
  seen?: { branch: string | null; tip?: string | null };
  /** 頼んだ人に見せた変更の数（null = 数えられなかった。消す直前に違っていれば断る。見せていなければ省く） */
  seenChanges?: number | null;
  /** 取り出していたブランチも消す（先は、取り込み済みでも控えに入れる） */
  deleteBranch: boolean;
  /** Kickoff が組の名前を割り当てたワークツリーなら、その組のコンテナとデータも消す */
  downVolumes: boolean;
  /** このワークツリーの DB から作った DB クライアントの接続も消す（消さなければ結び付きだけ外す） */
  dropDbConnections: boolean;
  /** GitHub 側のブランチも消す頼み（確かめて「消せる」だったものだけを渡す。消す直前に裏でもう一度確かめる。消さないなら null） */
  remote: RemoteDeleteRequest | null;
  /** そのワークツリーのフォルダ（とその中）で開いている内蔵ターミナルを止める（フォルダがゴミ箱へ移るので、残すと中のサーバーがゴミ箱の中で動き続けてポートも握ったままになる） */
  closeTerminals: boolean;
  /** 消したあと本体を最新にする（PR がマージされたあとの片付け。後片付けで） */
  pullMain: boolean;
  /** 頼んだチャット（AI。ゴミ箱の「誰が消したか」・後片付けができなかったときのお知らせ。画面からなら null） */
  byChatId: number | null;
  /** 頼んだウィンドウ（後片付けの知らせに載せる。AI・付けなかったら null） */
  windowId: string | null;
  /** 外付けのディスクのものを Mac の中へ写さない（呼ぶ側が、ゴミ箱に入れてすぐ完全に消すとき）。どこにもないコミットがあれば、消さずに残るので写す */
  skipCopy?: boolean;
  /** 消したことを画面に知らせない（呼ぶ側が、まとめて 1 つの知らせを出すとき。裏の後片付けがあれば、その知らせは出す） */
  quiet?: boolean;
  /** 同じワークツリーを使う、ほかのプロジェクトの作業場所（ポートの範囲・Docker の組・DB の接続の覚えはプロジェクトの作業場所ごとにあるので、一緒に片付ける） */
  alsoFor?: readonly { projectId: number; path: string }[];
  /** 全部のプロジェクトの作業場所（中にあれば断る。まとめて消す呼ぶ側が、読んだものを渡す。省けば読む） */
  elsewhere?: readonly GitWorktree[];
  /** 呼ぶ側が付けた片付け中の印（その印のまま消し、外すのも呼ぶ側。省けば、消す間だけ自分で付ける） */
  hold?: WorkplaceHold;
}

/** 本体へ戻したが、会話を引き継げなかったチャットと理由 */
export interface FailedMove {
  chatId: number;
  reason: string;
}

/** そのフォルダの内蔵ターミナルを数える・止める関数（terminal が createTerminal の中で worktrees.api.provideTerminals で登録する。数えるのは作業場所を移すときと同じ関数） */
export interface WorktreeTerminalsPort extends RunningTerminalsPort {
  /** dir（とその中）で動いているターミナルを、どのプロジェクトのものもすべて止める（つないでいるタブには止めた理由と終わりを知らせる） */
  stop(dir: string): void;
}

/** 消した結果 */
export interface FinishResult {
  worktrees: GitWorktree[];
  outcome: FinishOutcome;
  text: string;
  /** 裏で続ける後片付けの ID（なければ null） */
  cleanupId: string | null;
  failedMoves: FailedMove[];
  /** 消えたあとにできなかったこと（ゴミ箱の控えを合わせられなかったなら、戻し方も。なければ null）。消えてはいるので、失敗として扱わずに知らせる */
  warning: string | null;
}

export interface WorktreeRemoverDeps {
  store: Pick<WorktreeStores, "worktreeEnvs"> & Pick<ChatStoreDeps, "projects" | "chats">;
  runner: ChatRunPort;
  /** 移る予約の元に選んだブランチは消さない */
  moveBases: MoveBases;
  moveWorkplace: WorkplaceMoveApi["move"];
  envs: WorktreeEnvService;
  /** 後片付け（重ねた頼みの見分けも） */
  cleanups: WorktreeCleanups;
  /** 本体を最新にする（後片付けの pull） */
  pull: CleanupStepDeps["pull"];
  /** ブランチとフォルダのない記録を消すのを、自動のフェッチとぶつけない */
  withRepoLock: GitApi["withRepoLock"];
  /** compose のファイルがあるか（「コンテナとデータも消す」で組を共有していたかの見分け） */
  compose: Pick<ComposeReader, "findFiles">;
  trashBin: TrashApi;
  /** 内蔵ターミナル（terminal が登録した関数。なければ止めない） */
  terminals: () => WorktreeTerminalsPort | null;
  workplace: Pick<WorkplaceKit, "projectScopes">;
  /** GitHub 側のブランチを消す（後片付けの手順） */
  remoteBranches: Pick<RemoteBranches, "remove">;
  mergeChecks: readonly MergeCheck[];
  events: WorktreeEvents;
}
