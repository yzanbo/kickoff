# ゴミ箱の画面（`features/trash/ui`）

ツールパネルの「ゴミ箱」・設定の「ゴミ箱と整理」・コマンドの出力の下の［元に戻す］。

## 地図

| ファイル | 中身 |
|---|---|
| `stores/trash.ts`・`api.ts` | 一覧の店（プロジェクトごと・いくつかのプロジェクト `useProjectTrashes`・ゴミ箱のプロジェクト・どこにも出ないもの）と `trashApi` |
| `TrashTab.tsx`・`TrashRow.tsx`・`points.ts` | ツールパネルの「ゴミ箱」・1 行（アイコン・印・「誰が消したか」は持ち主が `trashKinds` に登録。元の場所の見せ方は ⌘K・AI と同じ `@shared/trash/origin`）。共通のノートのゴミ箱も notes が同じ部品で出す（見出し `title`） |
| `TrashSettings.tsx` | 設定の「ゴミ箱と整理」（`settingsItems` の `section: "trash"`。プロジェクトは projects、整理と会話記録は chat が入れる） |
| `TrashMarkRows.tsx` | コマンドの出力の下の［元に戻す］（印は `@shared/trash/marks`） |
| `trashActions.ts`・`trashText.ts` | 戻す（種類の `whileRestoring`）・完全に消す・消した直後の知らせ `showTrashedToast`・残り時間と確認の文 |

## 決まり

- `TrashTab` の `reveal` は外から頼まれた行（⌘K の「ゴミ箱」の節は、ゴミ箱の画面を出す projects が持つ。頼み `trashItem`）。一覧を読んでから、その行（`data-trash-id`）までスクロールして光らせる（戻すのは利用者）。もう戻した・消えた行は画面を開くだけ。受け取ったら `onRevealTaken` で頼みを片付ける。
- 会話の中の行（`TrashMarkRows`）は、まだゴミ箱にあるかを、開いたとき 1 回だけ聞く。
