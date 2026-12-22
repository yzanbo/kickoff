# ウィンドウをまたぐ書きかけの確かめ（`src/foundation/desktop/leave`）

アプリを終える・本体を閉じる・更新・DB を控えに戻す前に、全部のウィンドウの保存していない書きかけを確かめる。文の中身はメインへ渡さない（見分け・題名・短い見分けの文字だけ。記録に題名とパスを書かない）。

## 地図
- `leaveWindows.ts`: ウィンドウとの橋渡し（⌘Q `quitDrafts`・本体を閉じる `confirmMainClose`・更新 `confirmForUpdate`・控えに戻す `confirmForRestore`・ほかのウィンドウの書きかけのあるファイルを引く `dirtyFile`・画面の仕事の前に先に確かめる `prepare` と、その終え方 `finish`・IPC の `leaveHandlers`）。同時に動く確かめは 1 つ
- `leaveSession.ts`: 1 回分の順番（並べる → 全部の答え → 保存 → 入力を止めて見直す → 呼ぶ側の仕事 → 捨てる）
- `leaveCalls.ts`: 頼みを送って返事を待つ（受け取りは 3 秒、進まないのは 15 秒で利用者に聞く）
- 計画の決まりは `@shared/foundation/leave`、画面の受け手は `src/foundation/ui/document/leaveRequests.ts`

## 決まり
- 捨てる（`discard`）のは、呼ぶ側の仕事が済んだか、もう戻らないと決まってから。やめる・失敗したら `release` で入力を戻す。
- 画面の返事を時間切れなしで待たない（コアが詰まると終われなくなる）。頼みは `leaveCalls` を通す。
- 頼みは受け取るまで同じ番号で送り直す（作ったばかりの画面は受け手がない）。画面は同じ番号を 1 回だけ行う。
- 読み込み直した・落ちたウィンドウの前の答えは使わず、並べ直す。
