# 入力欄（`features/composer`）

チャット欄（書く欄・送り方・ピル・下の行）。選択は `src/features/ai/AGENTS.md`、添付は `src/features/attachments/AGENTS.md`。受け入れの一覧: `docs/features/cht.md`。

## 地図
- `ui/ChatComposerArea`: 上から 流れ → 作業中の知らせ → ピル → 定型文の列 → 送信待ち → 入力欄
- `ui/Composer`（`ComposerSend`・`composerModel`・`restrictionControl`・`barFitKey`）・`MessageField`（`messageFieldModel`・呼ぶ側の `keys`）
- キーの宣言 `ui/keys.ts`（書き直しの欄の queue・conversation・compact も読む）。案内のキーはいまのキーから作り、ないものは省く（土台の `keyHints`。送る・改行の案内は `useSendKeyHints`）
- `ui/useChatSend`（`createChatSend` が `when`・`hold` を決める）・`sendModeOf`・`useEditHold`
- 下書き `chatComposerDraft`（新チャット `newChatDrafts`）・`appendToDraft`・`caretInserter`・`focusComposer`・`handOffTargets.ts`（`viewing` で「いま見ているチャットに追加」）
- 差し込み `composerSlots`（`topRow`・右クリック・メーター・ピル・音声。`load` で渡し `loadComposerSlots` が描く前に読む）
- 要約 `ui/summary/`（中に AGENTS.md）

## 決まり
- 送り方は `useChatSend` 1 本。`handoff_from` は `submit` だけ、定型文「すぐ送る」は `sendOther`。
- 作業中の扱いは `composer:queue-mode`（`now` = いま / `later` = あとで）と ⌘Enter / ⇧⌘Enter。作業していなくて送信待ちが残るときは「すぐ送る / ためておく」。
- 送信ボタンの右のボタン（`ComposerSend.sendMenu`。右クリックも同じ）は置く側が渡すほかの送り先（チャットの画面は「子チャット」）。確かめでやめたら `SendCancelled`（失敗を出さない）。送れない理由 `blocked` があればどれも送らない。
- ピルの一覧は開いたときだけ呼ぶ関数で渡し、言葉は `ChipWord`・`.chip-detail`・`.chip-short-icon` の形（狭いとアイコンと数だけ）。
- 選択は `useChatOptions`。モデルに合わない選択は描くときに `fitChatOptions` で外す。Fast は対応が分からない間、希望を消さず実行にも渡さない。
- 添付は選んだ時点でアップロードし、送るか外すまで残す（途中・失敗は残す先ごとの `draftFiles` が持ち、新しいチャットは名前などを `waiting` に残す。`mergeAttachments` で入れ替え、チップは `AttachmentChip`）。ほかのチャットを読ませるのは「参照」。
- 高さは CSS（`field-sizing: content`）で伸ばす。`compact` のクラスは送信待ち・ピルの列にも付ける。

## 落とし穴
- 変換中の Enter は送らない（IME）。Esc は 2 回で中断（パネルを閉じるのにも使う）。録音中・候補の一覧で先に扱ったキーは見ない。
- 「いま」が伝えられない・圧縮を待つ間はコアが預かり、作業の終わりに送信待ちより先に送る。圧縮後指示は送信待ちに入らない（書き直しは `@/features/compact/ui/HeldEditComposer.tsx`）。
- 書き直す間は `useEditHold` で `PUT …/queue/editing` を知らせ直す。保存の前に送られたら、書いた文をふつうのチャット欄に移す。
- 圧縮中は停止のボタンを出さない。
- ピル・送信待ちを外の描く先（`ChatHost.chipsPortal`・`queueTarget`）に描くときは、会話へ移る前に `reveal` で画面を見せる。
- 下の行は 1 行に収める（`useComposerBarFit`）。決め打ちの幅で切り替えず測り、中身の幅が変わったら測り直す。
- 離れる瞬間にピントがあった欄は、戻ったらピントとキャレットを戻す（`useMessageField` の `memoryKey`）。初めにピントを置く動きは `wasFieldRestored` なら譲る。
- テスト: `ui/*.test.ts`（`composerModel`・`messageFieldModel`・`createChatSend`）。
