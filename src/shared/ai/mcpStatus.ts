// AI が知らせた MCP サーバーの様子（つながったか）。プロバイダーが作り（ProviderCallbacks.mcpStatus）、プロジェクトの信頼の機能が入力欄の上のピルとダイアログに出す

/** AI が知らせる MCP サーバーの状態（つながった・失敗・ログインが要る・つないでいる最中。止めたものは AI が知らせないので Kickoff が足す） */
export const MCP_STATES = ["connected", "failed", "needs_auth", "pending"] as const;
export type McpState = (typeof MCP_STATES)[number];

/** 1 つの MCP サーバーの様子（保存しない。Kickoff の道具は入れない） */
export interface McpServerStatus {
  name: string;
  /** どこの設定か（AI の言い方。Claude は project・user・local・claudeai・plugin・dynamic など。言わない AI は null） */
  scope: string | null;
  state: McpState;
  /** 失敗の理由（なければ null） */
  error: string | null;
}
