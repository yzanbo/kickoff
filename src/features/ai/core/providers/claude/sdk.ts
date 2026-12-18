// Claude のプロバイダーが使う SDK の API（外の SDK を閉じ込める 1 ファイル。テストは偽の SDK を渡す）
import type { Timers } from "@shared/foundation/time";
import { forkSession, getSubagentMessages, query } from "./wire";

/** ClaudeProvider が使う SDK の API（テストでは偽物を渡す） */
export interface ClaudeSdk {
  query: typeof query;
  forkSession: typeof forkSession;
  getSubagentMessages: typeof getSubagentMessages;
}

/** 本物の SDK */
export const realClaudeSdk: ClaudeSdk = { query, forkSession, getSubagentMessages };

/** ClaudeProvider に渡すもの（どれも省ける） */
export interface ClaudeProviderOptions {
  /** SDK の API（省けば本物） */
  sdk?: ClaudeSdk;
  /** Claude Code の実行ファイル（省けば resolveClaudeExecutable()。テストは "claude" などの決まった文字） */
  executable?: string;
  /** 1 回だけ聞くときの時間切れの予約（省けば本物。テストは @shared/foundation/testing/fakeScheduler） */
  timers?: Pick<Timers, "timer">;
}
