// ワークフロー（AI がスクリプトで多くのサブエージェントを順に・並行に動かすもの。Claude Code の Workflow ツール）の 1 回の様子。型のみ

/** ワークフローの中のサブエージェント 1 つ */
export interface WorkflowAgent {
  /** サブエージェントの ID（承認の依頼の出どころと結びつける。まだ始まっていなければ null） */
  agent_id: string | null;
  label: string;
  model: string | null;
  /** 属する段階の名前（段階を分けないワークフローなら null） */
  phase: string | null;
  state: "running" | "done" | "failed";
}

/** ワークフロー 1 回の様子（変わるたびに丸ごと渡し、チャットの記録 workflow の 1 行を書き換える） */
export interface WorkflowRunData {
  task_id: string;
  /** 始めた Workflow ツールの呼び出し ID */
  tool_use_id: string | null;
  name: string;
  /** 続きから再開するときに渡す ID（Workflow ツールの結果が届くまで null） */
  run_id: string | null;
  /** スクリプトの場所（会話のフォルダからの相対パス。外にある・まだ届いていないなら null） */
  script: string | null;
  /** 動かした会話（同じ会話からでないと、続きから再開できない） */
  session_id: string;
  /** cut = 終わりの知らせが来ないまま、作業が終わって止まった。stopped = これだけを止めた */
  status: "running" | "completed" | "failed" | "stopped" | "cut";
  /** いまの段階の名前（段階を分けない・まだ分からないなら null） */
  phase: string | null;
  /** 始まった順。終わったワークフローで running のままのものは、途中で止まった */
  agents: WorkflowAgent[];
  duration_ms: number | null;
}
