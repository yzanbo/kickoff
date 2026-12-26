// 機能の形（CoreFeature）と、組み立てた機能の並び（AssembledCore）。機能は createX(k, deps, env) で作り、
// 組み立て（@/app/core/assemble.ts）が並べ、serve.ts がルートを登録して始める・止める
import type { Context } from "hono";
import type { BusEvent } from "@shared/foundation/contract";
import type { ServerStatus } from "@shared/foundation/server";
import type { DeviceAuth } from "@/foundation/core/http/auth";
import type { Mountable } from "@/foundation/core/http/mount";
import type { AiToolGroup } from "@/foundation/core/aiTools/tool";

/** 機能の名前 */
export type FeatureName =
  | "settings" | "palette" | "storage" | "trash" | "projects" | "groups" | "ai" | "chat" | "guard" | "attachments" | "snippets" | "compact" | "subagents"
  | "childChats" | "visuals" | "remoteImages" | "providerSwitch" | "workplaceMove" | "queue" | "projectTrust" | "userView" | "notifications"
  | "files" | "aiConfig" | "git" | "worktrees" | "github" | "docker" | "database" | "notes" | "tasks" | "terminal" | "browser" | "ports" | "voice"
  | "meetingRecording" | "devices" | "diagnostics" | "chatExpiry" | "dbBackup" | "updates"
  | "folderMove";

/** 控えに戻したときの日時と、よけたものの名前に付ける ID（直しを流し直しても同じ結果になるよう、機能は「いま」を使わずこれを見る） */
export interface RestoreContext {
  id: string;
  /** 控えを取った日時（epoch ms） */
  backupAt: number;
  /** 戻すと決めた日時（epoch ms） */
  decidedAt: number;
}

/** 控えに戻したあとに残したもの（利用者に知らせる文と、開いて見せる場所。場所がなければ null） */
export interface RestoreLeftover {
  text: string;
  path: string | null;
}

export interface CoreFeature<Api = unknown> {
  readonly name: FeatureName;
  /** ほかの機能に出す API（上の機能が createX の deps で受ける） */
  readonly api: Api;
  /** HTTP のルート（取り決めの implement か、まだ乗せていない legacy） */
  readonly routes?: readonly Mountable[];
  /** AI のツールの組（組み立てが全部の機能の分を集め、実行ごとにレジストリで出す） */
  readonly aiTools?: readonly AiToolGroup[];
  /** 認証の外のページ（GET） */
  readonly pages?: Readonly<Record<`/${string}`, (c: Context) => Response | Promise<Response>>>;
  /**
   * 控えに戻したあと、DB より先に進んでいるファイルを直す（待ち受けの前に、組み立ての afterRestore.ts が決めた順に呼ぶ）。
   * 途中で落ちる・投げると次の起動でもう一度呼ぶので、済んだ所を二度直さないように書く
   */
  afterRestore?(ctx: RestoreContext): Promise<RestoreLeftover[]>;
  /** afterRestore の途中で何度も止まるので、飛ばして起動する（起動のたびに呼ぶ。直していないまま動くと失うものを、守る所） */
  skipAfterRestore?(): void;
  /** 待ち受けを始めたあとに呼ぶ（作った順） */
  start?(): void;
  /** 止める（serve.ts の close の順） */
  stop?(): void | Promise<void>;
  /** "first" は、ほかの機能と流れ続けている外部コマンドより先に止める（止める途中の知らせで通知を出さない・エージェントを先に止める） */
  readonly stopPhase?: "first";
  /**
   * 終わるときに待つ裏の仕事（消したあとの後片付けなど）。count はメインが終了の上限を延ばすかを決めるのに聞く数、settle は止める前に待つ（上限は機能が持ち、
   * 待ち切れなければ、できなかったことを機能が残して返す）
   */
  readonly lingering?: { count(): number; settle(): Promise<void> };
  /**
   * 利用者が ⌘Q などで終えるときに、全部済むまで待つ仕事の残りの数（利用者が頼んだまとめての削除など。0 なら待たない）。メインは、ウィンドウを隠したまま
   * 0 になるまで終え始めない（上限なし。待つのをやめる条件は quitHold.ts）。待てない終わり方（Mac の終了・更新など）では、上の lingering だけになる
   */
  finishBeforeQuit?(): number;
}

/** HTTP の土台が機能から受け取るフック */
export interface ServeHooks {
  /** 端末のトークンを呼び主にする（なければ端末は 401） */
  deviceAuth?: DeviceAuth;
  /** 端末の SSE に届けてよい知らせか（機能の SSE の表の access。この Mac の画面への頼み・端末に開いていない知らせは届けない） */
  deviceMaySee(event: BusEvent): boolean;
  /** /api/status の機能の分（作業中の数・スマホ連携のオン・会議の録音中か・終える前に済ませる仕事の数） */
  status(): Pick<ServerStatus, "agents" | "mobile_enabled" | "meeting_recording" | "work_before_quit">;
  /** AI の操作ツールの MCP のルート（/mcp/<名前>。実行ごとの鍵で受ける） */
  mcp?: { handle(server: string, req: Request): Response | Promise<Response> };
}

/**
 * 終わるときに裏の仕事を待つ上限（機能の lingering.settle）。メインは裏の仕事がある間だけ終了の上限を 5 秒から 30 秒に延ばすので、残りの止める手順（いつもの 5 秒）を
 * その中に収める（メインの LINGERING_SHUTDOWN_MS と同じ前提）
 */
export const LINGERING_SETTLE_MS = 25_000;

/** 終わるときに待つ裏の仕事の数（機能の lingering の合計） */
export const lingeringCount = (features: readonly CoreFeature[]): number => features.reduce((sum, f) => sum + (f.lingering?.count() ?? 0), 0);

/** 利用者が終えるときに、済むまで待つ仕事の残りの数（機能の finishBeforeQuit の合計） */
export const beforeQuitCount = (features: readonly CoreFeature[]): number => features.reduce((sum, f) => sum + (f.finishBeforeQuit?.() ?? 0), 0);

/** 組み立てた機能（作った順）と、HTTP の土台へのフック */
export interface AssembledCore {
  readonly features: readonly CoreFeature[];
  readonly hooks: ServeHooks;
}
