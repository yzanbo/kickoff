# AI のつなぎ込み（`features/ai`）

プロバイダー・ログイン・モデル選択・使用状況。チャット実行はプロバイダー API のみ使い SDK・CLI を直呼びしない。実装差異は `core/providers/AGENTS.md`。受け入れ: `docs/features/ait.md`。

## 地図
- `core/providers/types.ts`: `AgentProvider`・`ProviderTurnParams`・`ProviderCallbacks`。追加は `providers/index.ts` の `createProviders`
- `@shared/ai/providers`: AI ごとの名前・CLI・色・機能一覧 `PROVIDERS`（`providerCan`・`hasCapability`）
- `@shared/ai/chatOptions.ts`: 選択の決め方 `resolveChatOptions`。`runSpec.ts`: 動かし方のバッジ（深さは実測のみ）
- `core/usage/monitor.ts`（`UsageMonitor`）・`core/providers/keys.ts`（API キー）・`core/sessionDisposer.ts`（AI の会話を消す係）・`core/testing.ts`（偽物）
- `ui/provider/`（`ProviderPicker`・`useFeatureBlock`・`useProviderStatus`・`modelCatalog.ts`）・`ui/options/`（`chatOptionsRules.ts`・`useChatOptions.ts`。モデルの決まりは `@shared/ai/models.ts`、ask の選び方は `@shared/ai/askPick.ts`）・`ui/askPick/`（ask で選ぶ欄）・`ChatDefaultsFields`・`ui/usage/`・`ui/runSpec/`

## 決まり
- 読込は `core/index.ts`・`ui/index.ts` のみ。実装どうしは読まない（Cursor・Gemini は `acp/` の上）。
- AI ID は `PROVIDERS` の閉じた一覧。名前で if を書かず機能で分ける。1 回問い合わせ可否はコア `canAsk` と画面 capabilities の `ask` を一致させる。
- `ask` は `models` 対応の 4 AI で明示モデル・深さを指定可（Cursor は既定）。1 プッシュ既定は `askDefault` で解決し、画面は使い始めるたびに取り直す（`maxAge: 0`）。端末も呼ぶ `aiAskContract`（`routes/ask.ts`・`askApi`）は目的ごとのルートで、頼み文はコアだけが持つ。要約は `effort: null` を渡す（省くと Claude が low）。
- 選択は `resolveChatOptions` 1 つ（アプリ → プロジェクト表 `project_ai_defaults` → 送信時指定の順に上書き）。ファストモード可否は `providerCan(provider, "fast_mode")`＋モデル対応（`fastSupportOf`・`fitChatOptions`）に統一し、見せて送る値は `effectiveFastMode`（取得中・不明はオフ）。`useChatOptions` は `nextChatOptions` で AI・4 項目変化時のみ、受け取った値を合わせて 1 回で同期する。
- 失敗は `ProviderTurnResult` で返す（中断は `cancelled`）。`user`/`approval`/`result` はコアが記録。
- チャット AI は作成時決定、途中変更は `providerSwitch` のみ。別 AI の子チャットは会話を引き継がない。
- AI ツールは `params.tools` を各 CLI の MCP 形式に変換し、記録名は Claude Code に統一（`toolUse`）。守りは全 AI で `params.gate`。
- API キーは `secrets` に暗号化し応答・SSE・起動引数に出さない。他アプリや CLI の認証ファイル・DB・キーチェーンを直読せず、公式 CLI・SDK API のみ使う（取得不可枠は公式確認先を表示）。

## 落とし穴
- Copilot・Cursor は `KICKOFF_EXPERIMENTAL_PROVIDERS` 時のみ本物（他は `planned.ts`）。AI 追加時は `core/testing/providerAdapters.ts` も追加。
- 非対応機能は `useFeatureBlock` で止め、未起動チャット AI は裏タブで上書きしない。
- 使用状況（`get_usage` 含む）は `core/usage/AGENTS.md`。ステータスバーと設定の自動更新は共有店 `planUsageStore` が使う間だけ行う。
- Claude は Ultra でも `/usage`・`auth status` が `max` を返すため、枠は `accountInfo()`（`planOfDisplayName`）、ログインは `max_20x`（`authStatusPlan`）で `ultra` 判定する。
- ステータスバー使用状況（`StatusBarUsage.css`）は空枠・3 AI 以上や 5 枠以上のバーを省く（1000px 以下でバー、820px 以下/密時 1100px 以下で名前隠し）。
- テスト: `core/providers/contract.test.ts`・`core/**/*.test.ts`。
