# AI のつなぎ込み（`features/ai`）

プロバイダー・ログイン・モデルと選択・使用状況。チャットの実行はプロバイダーの API だけを使い、SDK・CLI を直に呼ばない。実装ごとの違いは `core/providers/CLAUDE.md`。受け入れの一覧: `docs/features.md` の `AIT-`。

## 地図
- `core/providers/types.ts`: API `AgentProvider`・`ProviderTurnParams`・`ProviderCallbacks`。足す所は `providers/index.ts` の `createProviders`
- `@shared/ai/providers`: AI ごとの名前・CLI・色・できること `PROVIDERS`（`providerCan`・`hasCapability`）
- `@shared/ai/chatOptions.ts`: 選択の決め方 `resolveChatOptions`。`runSpec.ts`: 動かし方のバッジ（深さは実際の値だけ）
- `core/usage/monitor.ts`（`UsageMonitor`）・`core/providers/keys.ts`（API キー）・`core/testing.ts`（偽のプロバイダー）
- `ui/provider/`（`ProviderPicker`・`useFeatureBlock`・`useProviderStatus`・`modelCatalog.ts`）・`ui/options/chatOptionsRules.ts`・`ChatDefaultsFields`・`ui/usage/`・バッジ `ui/runSpec/`

## 決まり
- ほかの機能は `core/index.ts`・`ui/index.ts` からだけ読む。実装どうしは読まない（Cursor・Gemini は `acp/` の上）。
- AI の ID は閉じた一覧（`PROVIDERS`）。AI の名前で if を書かず、できることで分ける。任意の機能（`models`・`fork`・`login`・`sessions`）は対応する AI だけが持つ。
- 選択は `resolveChatOptions` 1 つ（アプリの既定 → プロジェクトの既定 → 送るときの指定の順に、書いた項目だけを重ねる）。プロジェクトの既定は表 `project_ai_defaults`。
- 失敗は投げずに `ProviderTurnResult` で返す（止められたら `cancelled`）。記録の `user` / `approval` / `result` はコアが作る。
- チャットの AI は作るときに決め、途中で替えるのは providerSwitch だけ。違う AI の子チャットは会話を引き継がない。
- AI の操作ツールは `params.tools` を各 CLI の MCP の書き方に直すだけ。記録の名前と入力の形は Claude Code にそろえる（`toolUse`）。守りはどの AI も `params.gate`。
- API キーは `secrets` に暗号化して置き、応答・SSE・起動の引数に出さない。Kickoff 自身はほかのアプリ・CLI の認証ファイル・DB・キーチェーンを読まない。使用状況とログイン状態は公式の CLI・SDK の API で取得する。取らない枠は公式の確認先を出し、認証情報を直接読む方式へ戻さない。

## 落とし穴
- Copilot・Cursor は `KICKOFF_EXPERIMENTAL_PROVIDERS` のときだけ本物（ほかは `planned.ts`）。AI を足したら適合テストの adapter（`core/testing/providerAdapters.ts`）も足す。
- その AI にない機能は `useFeatureBlock` で理由を読んで止める（文はコアと同じ `providerFeatureMissing`）。前に出しているチャットの AI は裏のタブで上書きしない。
- 使用状況の取り方と見張り（プランの枠を読む決まり・get_usage）は `core/usage/CLAUDE.md`。
- 下の帯と設定の「使用状況」の自動更新は、使っている間だけ共有の店が行う（プランの枠は `planUsageStore`）。
- Claude のプランは、Claude Code が名前を変える前の種別で答える（Ultra でも `/usage` と `auth status` は `max`）。使用枠は `accountInfo()` の表示名（`planOfDisplayName`）、ログイン状態は段 `max_20x`（`authStatusPlan`）で `ultra` と読む。
- 下の帯の使用状況はウィンドウの幅で詰める（`FooterUsage.css`。1000px 以下でバー、820px 以下で枠の名前を見た目だけ隠し、名前は乗せたときの説明に出す。AI が 3 つ並ぶときは 1400px・1100px から）。それでも入らなければ帯の中で切る（はみ出すと画面の横幅が広がる）。
- テスト: `core/providers/contract.test.ts`（7 つの筋書き × 5 つの AI）・`core/**/*.test.ts`。
