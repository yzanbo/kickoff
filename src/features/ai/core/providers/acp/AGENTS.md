# ACP の変換係（`providers/acp`）

Agent Client Protocol の AI（Cursor `agent acp`・Gemini `agy acp`）の共通実装。CLI 差は `AcpProviderSpec`（`cursor/`・`gemini/`）で分け、AI 名で分岐しない。

## 地図
- `spec.ts`（`AcpProviderSpec`）・`provider.ts`（起動・`ask`）・`agent.ts`（起動・`openOutside`）・`turn.ts`（実行）・`prompting.ts`（送信・作業中発言）・`updates.ts`（記録変換）・`permissions.ts`（権限判定）・`unasked.ts`（頼みなし実行の見張り）。
- `config.ts`（モード・選択肢）・`catalog.ts`（モデル・コマンド記憶）・`compact.ts`（手動圧縮）・`delegation.ts`（サブエージェント・計画文書）・`sandbox.ts`（包む砂場。守る置き場・CLI 設定を保護）・`usage.ts`（使用枠）・`fork.ts`（`session/fork`）。
- `auth.ts`・`loginState.ts`（ログインと覚え直し `acpLoginWatch`）。

## 決まり
- agy の Lazy MCP は `call_mcp_tool` で届く。サーバー名完全一致のコアツール名と `Arguments`（JSON 文字列可）を `updates.ts` で正規化する。定義読み取りの `read_file` は読み取り扱い。
- コア MCP は `autoAllow` を効かせ、外部ラッパーは権限モードに従い計画モードでは自動許可しない。承認カードに呼び先を出し、サーバーとツールの組で許可を覚える。
- `gemini/provider.ts` の `TESTED_VERSION` を上げる際は、砂場外で `npm run probe:mcp -- agy` を流し、`call_mcp_tool`・`read_file` 区別・`tool_result` の `visual_id`・外部 MCP 計画モード拒否を確かめる（手順 `docs/dev-guide.md`）。
- 保存済みの聞かずに動かす規則（`savedRulesProblem`）があれば始めず、頼みなしの実行・変更が動いたら止める（`unaskedExemptDirs`・`ask` も）。
- 作業中発言は次の指示で送る（`steer` 対応なら即送信）。断り理由も次の指示で送り、巻き添え停止ツール（空 failed）は `SKIPPED_AFTER_REJECT` を出す。添付画像は `promptCapabilities.image` 時に image 塊も渡す。
- `ask` は一時フォルダの新規会話で聞き、削除 API がなければ閉じるだけ（agy は `~/.gemini` に残る）。
- モデル・深さ・コマンドは `AcpCatalog` に覚える。モデルごとの `thought_level` は一時会話の `session/set_config_option`（応答の `configOptions` や `config_option_update`）から集める（失敗後 5 分は再取得しない）。実行時もモデル先替え後の `configOptions` に合わせて `effortWithin` で深さを送る。
- 手動圧縮は `/compact` のみ送る（`compact.ts`）。`compaction_update` がなく `/compact` がコマンド一覧にあり `end_turn` なら記録、自動圧縮は知らせで記録。
- サブエージェント（`subagentOf`）は Agent 下にツールだけ出し結果は終わりに、計画文書（`planFileOf`）は終わりに承認なし ExitPlanMode で出す。
- 会話複製は `session/fork`（`sessionCapabilities.fork` 時）。agy は丸ごと複写のため `spec.sessionFork: "whole"` で `copySession` にし、chat は最後時点のみ使う。時点指定分岐対応時に印を足し `fork` を持たせる。
- 使用枠は `spec.usage` の CLI コマンドで読む（`usage_update` は文脈量）。未導入・API キー・未ログインでは起動せず、未ログイン応答時は覚えを直し短い理由を返す。
- プランは `spec.login.planOf` 整形値を `AcpLoginState` に覚え、`status()` の `plan`・`detail` と `readAcpUsage` の `ProviderUsage.plan` へ反映する。
