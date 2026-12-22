# AI を替えて会話を続ける（`features/providerSwitch`）

チャットの AI を替え、会話と Git の状態の資料を添えて続ける。受け入れの一覧: `docs/features/run.md`。

## 地図
- `core/providerSwitch*.ts`: `prepareAndCommitProviderSwitch`（準備してまとめて書く）・`core/routes.ts`
- `core/providerHandoffs.ts`: 表 `chat_provider_handoffs`・`chat_provider_sessions` の店（chat には `ProviderHandoffPort`）。トランザクション 4 つは `core/store.ts`
- `core/db/handoffs.ts`: 替え直してよいか `handoffBlocksSwitch`。`core/turn.ts`: 実行に足す contributor
- `ui/api.ts`・チップ `ProviderSwitchChip`・知らせ `ProviderHandoffNotice`・設定 `ui/{storage,contributes,settings/}`

## 決まり
- 渡す会話の記録は chat の `prepareTranscriptHandoff`（覚えた会話があれば、その位置より後の全部。写して始めたチャットは写した元の記録も）。準備と確定は chat の `ProviderSwitchPort`、段取りは `withIdleChat`。確定は確認のハッシュが同じときだけ。準備中に作業・会話・送信待ちが変わったら保存せず、作った長文ファイルを片付ける。
- 替え直してよいかは `handoffBlocksSwitch` 1 つ（確認・`switchProvider`・`commit` が使う）。
- 引き継ぎの印を取るのは命令の実行（読むだけの判定で取らない）。動かす直前に `sending` と書き、DB のトランザクションと対にする。
- モデルを呼ばない CLI のコマンドには引き継ぎを添えず、次の通常の指示まで残す。
- 送ったあとの失敗・中断・起動時の `sending` は受信不明にし、利用者が確かめるまで送り直さない（`confirmResendProviderHandoff`）。
- 替えられる AI は `SWITCHABLE_PROVIDERS`（名前で書かない）。チップは権限モード・送信待ち・作業中の子チャット・切り替え前への巻き戻しは記録で引き継ぐことを確かめてから替える（確認は「次回以降表示しない」で省け、設定の「チャット」で戻せる）。
- 替える先が作業場所を移しても会話を続けられない AI（`workplace_resume` がない）で、離れている間に作業場所を移していたら、覚えた会話は続けずに捨てる（`freshTarget`。記録は覚えの位置より前から渡す）。
- `prepareAndCommitProviderSwitch` と `retryProviderHandoffPreparation` は、切り替え時点より前の全記録と `provider_switched.from` から `todoHandoffContext` で未完了・持ち越しのできなかった ToDo を引き継ぎ文に添える（戻したときは元のセッションの一覧を続きに戻す）。

## 落とし穴
- chat の表は chat の店の操作（`chats.write`・`events.write`・`patchData`）で書く。上限と圧縮の実測は `NO_CONTEXT_LIMITS` で消す。会話記録の片付けには `rememberedSessions` で覚えを渡す。
- 区切り `provider_switched` より前への巻き戻し・分岐は chat が記録で引き継ぐ（ファイルは chat の控えから戻すので、区切りより前へも戻せる）。巻き戻したら、消した記録まで引き継いだ覚えを捨てる（`ProviderHandoffPort.rewound`）。セッションの消失は確かめ済みの厳密なエラーだけで認める。
- 包み（`core/turn.ts`）の `patch` は足す引き継ぎの文だけを返す。家系・タスクの文脈は、動かすセッションが決まってから chat が選ぶ（新しいセッションに作り直したら添え直す）。
- 集める前の失敗も `afterTurn` で戻す。知らせは `ChatLive.provider_handoff` が止まっている間だけ理由を読む（見張りで取りに行かない）。
- テスト: `ui/*.test.ts`・`core/*.test.ts`・`core/routes.test.ts`・`core/prompts.snapshot.test.ts`。
