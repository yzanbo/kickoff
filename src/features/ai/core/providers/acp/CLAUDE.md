# ACP の変換係（`providers/acp`）

Agent Client Protocol で話す AI（Cursor の `agent acp`・Gemini の `agy acp`）の共通の実装。CLI ごとの違いは `AcpProviderSpec`（`cursor/`・`gemini/` が決める）で分け、AI の名前で if を書かない。

## 地図
- `spec.ts`（CLI ごとの違い `AcpProviderSpec`）・`provider.ts`（状態・実行の起動・`ask`）・`agent.ts`（エージェントの起動・実行の外の `openOutside`）・`turn.ts`（1 回の実行）・`prompting.ts`（指示を送る・作業中に伝える）・`updates.ts`（知らせを記録に）・`permissions.ts`（権限の頼みに守りを当てる）・`unasked.ts`（頼みなしに動いた呼び出しの見張り）。
- `config.ts`（モード・設定の選択肢）・`catalog.ts`（モデルの一覧と / のコマンドの覚え）・`compact.ts`（手での圧縮）・`delegation.ts`（サブエージェント・計画の文書）・`sandbox.ts`（包む砂場。守る置き場と CLI の設定は書かせない）・`usage.ts`（プランの使用枠）・`fork.ts`（会話を写す `session/fork`）。
- `auth.ts`・`loginState.ts`（ログインと覚えの直し `acpLoginWatch`）。

## 決まり
- agy 1.5.30 の Lazy MCP は `call_mcp_tool` で届く。サーバー名が完全一致するコアのツール名と `Arguments`（JSON 文字列も可）を `updates.ts` で正規化する。定義ファイルの `read_file` は読み取りとして扱う。
- コアの MCP は `autoAllow` が効く。外部のラッパーは権限モードに従い、計画モードで自動許可しない。承認を覚えるのはサーバーとツールの組ごと（`permissions.ts`）。
- CLI に保存した聞かずに動かす規則（`savedRulesProblem`）があれば始めず、見落として頼みなしに流す・書く呼び出しが動いたら止める（`unaskedExemptDirs`。`ask` も）。
- 作業中の発言は次の指示で送る（`steer` 対応ならすぐ）。断った理由も次の指示で送り、その際に止まったツール（中身のない failed）は `SKIPPED_AFTER_REJECT` と出す。添付画像は `promptCapabilities.image` があれば image の塊でも渡す。
- `ask`（名前付け・要約）は一時フォルダの新しい会話で聞き、消す API がなければ閉じるだけ（agy は `~/.gemini` に残る）。
- モデル・深さ・コマンドの一覧は `AcpCatalog` に覚える。モデルごとの深さ（`thought_level`）は一時会話で `session/set_config_option` し、`configOptions`・`config_option_update` から集める（失敗後 5 分は再取得しない）。実行時もモデルを先に替え、その応答の `configOptions` に合わせて深さを送る（`effortWithin`）。
- 手での圧縮は `/compact` だけを送る（`compact.ts`）。コマンド一覧にあり `compaction_update` がなければ、`end_turn` で手動の圧縮を記録する。自動圧縮は知らせを受けて記録する。
- サブエージェント（`subagentOf`）は Agent の下にツールだけを出し、結果は作業の終わりに出す。計画の文書（`planFileOf`）は作業の終わりに ExitPlanMode の形で出す（承認なし）。
- 会話を写すのは `session/fork`（`sessionCapabilities.fork` のときだけ）。agy は丸ごと写す（時点は指せない）ので `spec.sessionFork: "whole"` で `copySession` にし、chat は会話の最後の時点からだけ使う。ACP が時点を指す分岐を出したら、印を足して `fork` を持たせる。
- 使用枠は `spec.usage` の CLI コマンドで読む（`usage_update` は文脈量）。CLI 未導入・API キー・未ログインでは起動しない。CLI が未ログインと答えたら覚えを直し、失敗は短い理由で返す。
- プランは `spec.login.planOf` で整えた値を `AcpLoginState` に覚え、`status()` の `plan`・`detail` と `readAcpUsage` の `ProviderUsage.plan` へ反映する。
