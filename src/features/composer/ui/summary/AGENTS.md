# 入力欄の要約（`composer/ui/summary`）

入力欄の文を AI で短くする（下の行の［要約］と ▾・右クリック・⌥⌘S）。受け入れ: `docs/features.md` の `CHT-063`（スマホは `MOB-029`）。

## 地図
- 決まり（範囲・場所・押せない理由・届いた時の決め方・文）は `@shared/composer/draftSummaryFlow.ts`、店（欄ごとの待ち・届いた答え・案・失敗）は `@shared/composer/summaryStore.ts`。スマホも同じものを使う。
- `useDraftSummary.ts`: 入力欄とつなぐ hook（店はウィンドウに 1 つ。鍵 = `ComposerDraft.id`）。`useComposerSummary.tsx`: `Composer` に渡す部品の組。
- `SummaryButton`（本体と ▾）・`SummaryPickPanel`（ai の `AskPickFields`）・`SummaryProposal`（案の欄）・`SummaryMenuItems`（右クリック）・`DraftSummary.css`（`draft-summary-*`）。
- ルートは `aiAskContract` の `draft-summary`（頼み文はコアだけが持つ。`ai/AGENTS.md`）。入れ方は `../fieldEdit.ts` の `replaceInField`。

## 決まり
- 本体は欄の AI（`ChatProviderContext`）の軽いモデルで `model_id` を省く。▾ は選んだ AI・モデル・深さ・指示で、`effort` は省かず `null` も送る（省くと Claude が low）。選んだものは保存しない。
- 頼んだら文の欄にピントを戻す。答えは届いた時に、描かれている欄が受け手として 1 回だけ決める（`arrivalAction`）。受け手がいなければ案で残し、戻ってきても決め直さない（裏のタブは状態を残したまま隠れるため）。
- すぐ入れるのは、確かめずに置き換える（`summaryAutoReplace`）・見ている（文の欄が見えていて、ピントがその欄の枠の中）・頼んだ文が残っている ときだけ。変換中なら `compositionend` を待って決め直す。キャレットは伸び縮みした分ずらして戻す。
- 案は書きかけと一緒に生きる: 書きかけの店の「消した」「移した」（`clearDraft`・`discardNewChatDraft`・`moveDraftToProject`・`moveNoteDrafts`・`forgetNoteDrafts`）と送った時に消す・移す。利用者が文を空にしただけでは消さない。残さない書きかけ（`memory:`）は欄が消えたら消す。店は 20 欄まで。
- 案の欄のキー（⌘Enter・Esc）は案の欄で使い切り、入力欄の枠のキー（中断・権限モード）に回さない。案の欄の文の欄に `.composer-field` を付けない。
- 使わないときは何も読まない: AI の状態は読むだけ（`active: false`）、説明のモデル名は乗せた時だけ、モデルの一覧はパネルを開いた時だけ読む。

## 落とし穴
- 狭くて下の行が詰まると ▾ を隠す（`fit-narrow`）。パネルは右クリックの「AI を選んで要約…」から開ける。
- 置き換えは `execCommand` で ⌘Z に入れる。文の欄にピントを移せなければ `setText`（⌘Z は効かない）。
- テスト: `../fieldEdit.test.ts`・`@shared/composer/draftSummaryFlow.test.ts`・`@shared/composer/summaryStore.test.ts`。
