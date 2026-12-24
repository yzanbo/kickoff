// メッセージを送らないセッション（制御の API だけを呼ぶ。モデルへのリクエストは発生しないので、使用枠を消費しない）
import os from "node:os";
import { SETTINGS_DELIVERY, type Options, type Query, type SDKUserMessage } from "./wire";
import type { ClaudeSdk } from "./sdk";
import type { CommandsScope } from "@/features/ai/core/providers/types";
import { agentEnv } from "./env";
import { mcpjsonNames } from "./projectMcps";

/** セッションを開くのに要るもの（SDK の query 関数と Claude Code の実行ファイル） */
export interface IdleSessionDeps {
  query: ClaudeSdk["query"];
  executable: string | undefined;
}

/** セッションの場所と読む設定（省けば Kickoff のフォルダで、どの設定も読まない） */
export type IdleSessionPlace = Pick<Options, "cwd" | "settingSources" | "settings" | "model">;

/**
 * / のコマンドと、ultracode を使えるかを聞くセッションの場所と設定。作業場所を読まないとき（信頼していない・まだ聞いていない）は、一時フォルダで自分の設定だけを読む
 * （作業場所で開くと、Claude Code の起動でリポジトリの設定のフック・MCP サーバーが動きうるため）。読むときは止める MCP を実行と同じく設定で止める
 */
export function commandsSessionOf(cwd: string, scope: CommandsScope): IdleSessionPlace {
  if (!scope.workplace) return { cwd: os.tmpdir(), settingSources: ["user"] };
  const stopped = mcpjsonNames(scope.stoppedMcps);
  return { cwd, settingSources: ["user", "project", "local"], ...(stopped.length > 0 ? { settings: { disabledMcpjsonServers: stopped } } : {}) };
}

/** セッションを一瞬開いて fn を呼び、終わったら閉じる（使用枠・モデル・/ のコマンド） */
export async function withIdleSession<T>(deps: IdleSessionDeps, fn: (q: Query) => Promise<T>, extra: IdleSessionPlace = {}): Promise<T> {
  let release!: () => void;
  const idle = new Promise<void>((resolve) => (release = resolve));
  async function* noMessages(): AsyncGenerator<SDKUserMessage> {
    await idle;
  }
  const q = deps.query({
    prompt: noMessages(),
    options: { env: agentEnv(), settingSources: [], pathToClaudeCodeExecutable: deps.executable, ...SETTINGS_DELIVERY, ...extra },
  });
  try {
    return await fn(q);
  } finally {
    release();
    q.close();
  }
}
