# ACP の変換係（`providers/acp`）

Agent Client Protocol で話す AI（Cursor の `agent acp`・Gemini の `agy acp`）の共通の実装。CLI ごとの違いは `AcpProviderSpec`（`cursor/`・`gemini/` が決める）で分け、AI の名前で if を書かない。

## 地図
- `spec.ts`（CLI 差異 `AcpProviderSpec`）・`provider.ts`（状態・起動）・`ask.ts`・`tempSession.ts`（1 回問い合わせ）・`agent.ts`・`turn.ts`・`turnSetup.ts`・`prompting.ts`・`updates.ts`・`toolCall.ts`・`permissions.ts`・`unasked.ts`。
- `config.ts`（モード・設定）・`catalog.ts`（モデル・/ コマンド）・`compact.ts`（手動圧縮）・`delegation.ts`（サブエージェント・計画文書）・`sandbox.ts`（砂場・設定保護）・`usage.ts`（使用枠）・`fork.ts`（`session/fork`）・`auth.ts`・`loginState.ts`（ログイン状態）。

## 決まり
- agy の Lazy MCP は `call_mcp_tool` で届き、コア一致の名と `Arguments` を `toolCall.ts` で正規化する（`read_file` は読み取り扱い）。コアの MCP は `autoAllow` が効き、外部は権限モードに従う（計画モードの自動許可なし）。
- `gemini/provider.ts` の `TESTED_VERSION` 更新時は、砂場外で `npm run probe:mcp -- agy` で `call_mcp_tool`・`read_file`・`visual_id`・外部 MCP 計画拒否を確認（`docs/dev-guide.md`）。
- CLI に保存した許可規則（`savedRulesProblem`）があれば始めず、見落としの頼みなし実行は `unaskedExemptDirs` で止める。
- 作業中の発言は次の指示で送る（`steer` 対応ならすぐ）。断った理由も次に送り、止まったツールは `SKIPPED_AFTER_REJECT`。画像は `promptCapabilities.image` があれば渡す。文の塊は agy が区切りなしでつなぐので `textBlocks` で空行を挟む。
- `ask`（`ask.ts`・`tempSession.ts`）は一時フォルダの新会話で聞き、消す API がなければ閉じるだけ。`models` 対応時（Gemini）は `session/set_config_option` でモデル・深さを反映し、非対応（Cursor）と `askDefault` は AI 既定を返す。答えが CLI の失敗の知らせ（agy の利用上限は stopReason `end_turn` の文）なら `spec.askFailure` で投げる（確かめた形だけ。Cursor は未確認で持たない）。
- モデル・深さ・コマンドは `AcpCatalog` に覚える。モデルごとの深さ（`thought_level`）は一時会話の `session/set_config_option`（応答の `configOptions`・`config_option_update`）で集め、実行時もモデルを先に替えて応答に合わせ `effortWithin` で送る。
- 実行だけの環境変数は `spec.turnEnv`（agy の自動圧縮の上限）。手動圧縮は `/compact` を送り（`compact.ts`）、`compaction_update` がなくコマンド一覧にあり `end_turn` で終われば記録する。
- サブエージェント（`subagentOf`）は Agent 下に出す。`parseForeignToolCallId`（agy `<子ID>:<call_id>`）と他セッション通知は親 `flushText` を分断せず二重プレフィックスも避ける。`rejected` は会話別に持ち承認依頼へ `agentId` を渡す。`createSubagentTracker` は `subagentTools` と重複排除し内部手順・進捗・完了・入れ子を同期する（既完了 ID は再送しない）。計画文書は ExitPlanMode で出す。
- ToDo は `spec.todosOf`（agy `update_steps`）と `spec.notification`（Cursor `cursor/update_todos`）で `cb.todos` へ渡す。他セッションの呼び出し ID は `foreignToolCalls` に控え、サブエージェント分を捨てる。
- 会話を写すのは `session/fork`。agy は `spec.sessionFork: "whole"` で `copySession` にする。
- 使用枠・プランは `spec.usage` と `spec.login.planOf` で読む。API キー・未ログインでは枠を起動しない。
- agy の `/usage` は `spec.localCommands` で 1.5.31 以降に限り単独で送る。文脈を前に付けるとモデルに届く。設定の使用枠は引き続き `agy usage --json` で読む。
