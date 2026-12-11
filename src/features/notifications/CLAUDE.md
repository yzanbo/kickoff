# 通知（`features/notifications`）

完了・失敗・回答待ち・AI からの知らせ・CI の失敗を、見ていない人に Mac の通知とスマホのプッシュで知らせる。作業中・回答待ち・未読の数を Dock の隅に出す。受け入れ: `docs/features.md` の `MOB-`。

## 地図
- `core/center.ts`: 知らせるかの判断（1 か所）。届け先 `NoticeSink`（`desktop` = Mac、`push` = devices の `pushSink.ts` が `addSink`）
- `core/viewing.ts`（`PUT /api/viewing`）・`core/notices.ts`（文。形 `Notice` は `@shared/foundation/ipc/notifications`）・`core/tools.ts`（`notify_user`）
- `ui/viewingReport.ts`・`ui/notificationClicks.ts`・`ui/native.ts`
- Dock: 集計対象 `ui/dockBadge.ts`（`cornerCounts`。読んだ失敗は出さない）・丸の位置と色 `ui/dockIconModel.ts`・更新順 `ui/dockIconUpdater.ts`・描画 `ui/dockIcon.ts`（PNG はメインの `desktop/app/dockIcon.ts` が当てる）
- メニューバー: 材料 `core/menubar.ts`（hostRun が `notifications.menubar` で送る）・一覧 `@shared/notifications/menubarModel`・部品 `desktop/menubar.ts`（指示 `menubarCommand.ts`・動き `menubarActions.ts`・色 `menubarColors.ts`）・描く `native/kickoff-menubar/main.swift`（形 `@shared/notifications/menubarHelper`）・画面で開く `ui/menubarOpens.ts`・設定 `ui/settings/`。新しい版の印は updates の `watchUpdateNotice`（app が `setUpdate`）
- 状態と角・IPC: `@shared/notifications/stateBadges`・色と件数 `ui/stateBadgeModel.ts`
- Pinstage: `desktop/index.ts` が届いた状態をバッジに変え、`desktop/pinstageBadges.ts` が更新順と終了、`desktop/pinstageBadgeFile.ts` がファイル（`<アプリ ID>.json`。前の ID `LEGACY_BUNDLE_IDS` は最初に片付ける）。受け入れ `SET-028`。

## 決まり
- 見ているチャットの通知は出さない（呼び主ごと。見ていない端末には送る）。親・先祖を見ていれば子孫の分も出さない（`seenFromAncestor`）。スマホで頼んだ片付けの結果は `announce` で見ていても送る。
- 知らせに秘密を載せない: プッシュの文はチャットの名前と状態だけ（中身・失敗の理由を載せない。片付けの結果は理由を 1 行）。Expo Push にアクセストークンを付けない。
- CI の失敗は `push` に渡さない。`window.kickoff` は `ui/native.ts` だけ。
- 完了に添える行（`addTurnNote`。tasks の人の番へ移したタスク）は毎回読み、Mac の本文だけに足す（プッシュ・Dock・メニューバーに入れない）。
- Dock の丸の色は画面の状態の点（`--dot-*`）をその場で読む。標準の赤い数字（`setBadgeCount`）は使わない。
- メニューバーの色は `menubarColors.ts` に `--dot-*` と同じ値の dark / light の組で置く（テストが突き合わせる）。補助コマンドは外観で選んで描くだけで、何を出すかは `menubarCommand.ts`（形を変えたら `main.swift` も）。
- Pinstage には macOS 製品版だけ、集計済みの件数と表示用の情報を渡す（チャットの情報は渡さない）。Dock 設定がオフ・読み込み中・集計元が消えたら空配列。描画に失敗しても件数は送る。

## 落とし穴
- 1 つの届け先が送れなくても、ほかは止めない。
- Dock のアイコンは、画面が描き直さずに消える（閉じる・読み込み直す・落ちる）とメインが戻す。描くのは数・テーマが変わったときだけ（描いている間に変わったら古い絵を当てない）。
- Pinstage の書き出しの失敗は最新の内容だけ再試行する。終了をやめたら書き出しを続け、終了が決まったときだけ書き込みを止めて最後に JSON を消す。
- メニューバーで選んだ行き先はメインが `openRequest` で持ち、画面が読み込んだときにも引く。
- テスト: `core`・`ui`・`desktop` の `*.test.ts`。
