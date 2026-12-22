# Claude Code のつなぎ込み（`providers/claude`）

外の形を写すのは `wire.ts`（`TESTED_VERSION`）・`internals.ts` だけ。

## 地図
- `provider.ts`（状態・実行の起動）・`run.ts`（1 回の実行）・`policy.ts`（PreToolUse のフック。守りと権限モード）・`sandbox.ts`（砂場の設定）・`protectedPlaces.ts`（Claude Code が見ない守る置き場）・`projectMcps.ts`・`mcpStatus.ts`（作業場所の MCP）・`compactMeasure.ts`（自動圧縮の枠）・`turnTracker.ts`（結果の読み取り）

## 決まり
- 守る置き場のうち `.claude`・`.mcp.json` と git のフック・設定は、Claude Code 自身が守る（砂場がいつも書かせず、Auto mode でもファイルの変更を判定役に回す）ので任せる。`.claude` を丸ごと砂場で止めると、サブエージェントのワークツリー（`.claude/worktrees`）が作れない。
- 砂場の資格情報は Claude Code の既定（`sandbox.credentials` を渡さない = preset `standard`）のまま。砂場の中のコマンドは ~/.ssh の鍵・~/.aws・~/.config/gcloud などのログインの置き場を読めない（npm・gh・Git の https・Docker・キーチェーンは読める）。Codex・agy の砂場は隠さないので、AI によって違う。
- 設定（`settings`）と砂場の設定は `SETTINGS_DELIVERY`（標準入力の initialize）で渡す。最初の指示と Query への頼みは、Claude Code が受け取ったと答えるまで待つ。
- Claude Code が見ない置き場（`.codex`・`.agents`・`.gemini`）は、砂場の `denyWrite` に足し（`claudeUnwatchedDirs`。書ける場所を含むものは除く）、ファイルの変更はフックで権限モードに関係なく承認カードにする（`unwatchedTargets`。計画モード・砂場なしは聞かない）。
- 起動の環境変数（`env.ts` の `agentEnv`）で `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` を渡し、Claude Code 自身の自動のメモリを切る。書き込み先の例外（`claudeWriteExceptions`）は `plans` だけで、メモリの置き場は例外にしない。
- `wire.ts` の `TESTED_VERSION` を上げる際は、砂場外で `npm run probe:mcp -- claude` を流し、`allowedTools`・`canUseTool`・`tool_use` / `tool_result` の `visual_id` 保持・計画モード非自動許可を確かめる（手順 `docs/dev-guide.md`）。計画モードの外部 MCP（`readOnlyHint` なし）は、Claude Code が聞かずに通さず `canUseTool`（承認カード）に回す（2.1.351 で実測）。

## 落とし穴
- 入力を閉じるのは `session_state_changed` の `idle` で裏の作業がないとき（`result` だけでは閉じない）。`promptId` を渡す（巻き戻しの目印）。指示に添える文脈は `turnContextHook`。承認の待ち時間は `APPROVAL_WAIT_S`。圧縮は要約の `compact` を先に出す。
- `auto_mode_unchecked` の拒否による is_error の success は断った訳を失敗の理由に（`turnTracker.ts`）。`unfinished_at_resume` は記録しない（前の作業は終わりで閉じた）。
- 実行の外（使用枠・モデル・/ のコマンド）は送らないセッション `withIdleSession`。/ のコマンドは作業場所を読まない扱い（`CommandsScope`。信頼していない・まだ聞いていない）なら一時フォルダで自分の設定だけを読み、読むなら止める MCP を実行と同じく止める（`commandsSessionOf`）。使用枠とプラン種別は SDK の実験的な API だけで取る。分岐は直近の区切りだけを写す。乗り換え・移動は同名のフォルダも写す（`sidecar.ts`）。
- 自動圧縮の上限は設定 `autoCompactWindow`。枠は計算せず `getContextUsage` で読む（init と圧縮のあと）。コンテキストの上限は `modelUsage` のメインのモデルの行だけ（`windowOf`）。
- `askOnce` は空の一時フォルダで動かし、ほかの AI と同じ `ASK_TIMEOUT_MS` で止める（`abortController`）。
