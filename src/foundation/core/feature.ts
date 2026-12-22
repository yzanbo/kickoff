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
  | "settings" | "palette" | "trash" | "projects" | "groups" | "ai" | "chat" | "guard" | "attachments" | "snippets" | "compact" | "subagents"
  | "childChats" | "visuals" | "remoteImages" | "providerSwitch" | "workplaceMove" | "queue" | "projectTrust" | "userView" | "notifications"
  | "files" | "aiConfig" | "git" | "worktrees" | "github" | "docker" | "database" | "notes" | "tasks" | "terminal" | "browser" | "ports" | "voice"
  | "meetingRecording" | "devices" | "diagnostics" | "chatExpiry" | "dbBackup";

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
}

/** HTTP の土台が機能から受け取るフック */
export interface ServeHooks {
  /** 端末のトークンを呼び主にする（なければ端末は 401） */
  deviceAuth?: DeviceAuth;
  /** 端末の SSE に届けてよい知らせか（機能の SSE の表の access。この Mac の画面への頼み・端末に開いていない知らせは届けない） */
  deviceMaySee(event: BusEvent): boolean;
  /** /api/status の機能の分（作業中の数・スマホ連携のオン・会議の録音中か） */
  status(): Pick<ServerStatus, "agents" | "mobile_enabled" | "meeting_recording">;
  /** AI の操作ツールの MCP のルート（/mcp/<名前>。実行ごとの鍵で受ける） */
  mcp?: { handle(server: string, req: Request): Response | Promise<Response> };
}

/** 終わるときに待つ裏の仕事の数（機能の lingering の合計） */
export const lingeringCount = (features: readonly CoreFeature[]): number => features.reduce((sum, f) => sum + (f.lingering?.count() ?? 0), 0);

/** 組み立てた機能（作った順）と、HTTP の土台へのフック */
export interface AssembledCore {
  readonly features: readonly CoreFeature[];
  readonly hooks: ServeHooks;
}
