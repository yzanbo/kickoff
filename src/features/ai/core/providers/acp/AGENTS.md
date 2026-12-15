# ACP の変換係（`providers/acp`）

Agent Client Protocol で話す AI（Cursor の `agent acp`・Gemini の `agy acp`）の共通の実装。CLI ごとの違いは `AcpProviderSpec`（`cursor/`・`gemini/` が決める）で分け、AI の名前で if を書かない。

## 地図
- `spec.ts`（CLI ごとの違い `AcpProviderSpec`）・`provider.ts`（状態・実行の起動・`ask`）・`agent.ts`（エージェントの起動・実行の外の `openOutside`）・`turn.ts`（1 回の実行）・`prompting.ts`（指示を送る・作業中に伝える）・`updates.ts`（知らせを記録に）・`permissions.ts`（権限の頼みに守りを当てる）・`unasked.ts`（頼みなしに動いた呼び出しの見張り）。
- `config.ts`（モード・設定の選択肢）・`catalog.ts`（モデルの一覧と / のコマンドの覚え）・`compact.ts`（手での圧縮）・`delegation.ts`（サブエージェント・計画の文書）・`sandbox.ts`（包む砂場。守る置き場と CLI の設定は書かせない）・`usage.ts`（プランの使用枠）・`fork.ts`（会話を写す `session/fork`）。
- `auth.ts`・`loginState.ts`（ログインと覚えの直し `acpLoginWatch`）。

## 決まり
- agy の Lazy MCP は `call_mcp_tool` で届き、コア一致の名と `Arguments` を `updates.ts` で正規化する（`read_file` は読み取り扱い）。コアの MCP は `autoAllow` が効き、外部は権限モードに従う（計画モードの自動許可なし）。
- `gemini/provider.ts` の `TESTED_VERSION` を上げる際は、砂場外で `npm run probe:mcp -- agy` を流し、`call_mcp_tool`・`read_file` 区別・`tool_result` の `visual_id`・外部 MCP 計画モード拒否を確かめる（手順 `docs/dev-guide.md`）。
- CLI に保存した許可規則（`savedRulesProblem`）があれば始めず、見落としの頼みなし実行は `unaskedExemptDirs` で止める。
- 作業中の発言は次の指示で送る（`steer` 対応ならすぐ）。断った理由も次に送り、止まったツールは `SKIPPED_AFTER_REJECT`。画像は `promptCapabilities.image` があれば渡す。
- `ask` は一時フォルダの新しい会話で聞き、消す API がなければ閉じるだけ。
- モデル・深さ・コマンドは `AcpCatalog` に覚える。モデルごとの深さ（`thought_level`）は一時会話の `session/set_config_option`（応答の `configOptions`・`config_option_update`）で集め、実行時もモデルを先に替えて応答に合わせ `effortWithin` で送る。
- 手動圧縮は `/compact` を送り（`compact.ts`）、`compaction_update` がなくコマンド一覧にあり `end_turn` で終われば記録する。
- サブエージェント（`subagentOf`）は Agent 下にツールだけ出し終わりに出す。`createSubagentTracker` を持つ CLI（agy）はローカル実行記録から会話 ID・実行モデル・深さを補い、並行起動でも会話 ID で個々のカードへ振り分ける。計画文書（`planFileOf`）は終わりに ExitPlanMode で出す。
- ToDo は `spec.todosOf`（agy `update_steps`）と `spec.notification`（Cursor `cursor/update_todos`）で `cb.todos` へ渡す。他セッションの呼び出し ID は `foreignToolCalls` に控え、サブエージェント分を捨てる。
- 会話を写すのは `session/fork`。agy は `spec.sessionFork: "whole"` で `copySession` にする。
- 使用枠・プランは `spec.usage` と `spec.login.planOf` で読む。API キー・未ログインでは枠を起動しない。
- agy の `/usage` は `spec.localCommands` で 1.5.31 以降に限り単独で送る。文脈を前に付けるとモデルに届く。設定の使用枠は引き続き `agy usage --json` で読む。
