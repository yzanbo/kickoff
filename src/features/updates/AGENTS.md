# 版と更新（`features/updates`）

この版の番号を出し、新しい版を確かめて入れる（electron-updater）。受け入れの一覧: `docs/features/set.md` の `SET-029` から。

## 地図
- 版の情報: `scripts/build-stamp.mjs` が作り、`electron.vite.config.ts` がメインに `__KICKOFF_BUILD__` として埋め込む。読むのは `desktop/buildInfo.ts` だけ（形は `@shared/updates/types`、文は `buildLabel`）。
- メイン: `desktop/index.ts`（`updatesDesktop`。IPC・メニューの「アップデートを確認…」・版が変わったときの HTTP キャッシュ `cacheReset.ts`）・殻 `updater.ts`・移り変わり `updateModel.ts`。様子の読み方（確かめないか・版・知らせる版 `noticeVersionOf`）はメインと画面で `@shared/updates/state` 1 つ。知らせる版はメニューバーの印にも出す（`watchUpdateNotice`。notifications へは `src/app/desktop` がつなぐ）。
- 設定 `@shared/updates/settings`（自動で確かめる・飛ばした版）。メインはコアに RPC の `updates.settings` で聞く。配る場所は `@shared/updates/distribution.json` 1 か所（publish も読む）。
- コア: `core/`（画面のキャッシュと更新のファイルを storage に登録。消してよいかはメインに `UpdatesHost` で聞く。取得中や、入れるのを待つ間は `filesHeldReason` で断る）。
- `ui/`: 更新の知らせと ⚙ の印 `UpdateNotice`（決まりは `updateNoticeModel.ts`。settings の `settingsSlots` に入れる）・節 `AboutSettings`・様子の店と見張り `updatesStore.ts`。`window.kickoff` は `ui/native.ts` だけ。

## 決まり
- 確かめるのは印鑑で署名した製品版（作り方 `release`・`local`）だけ。開発版・`ADHOC=1` の版は確かめない（印鑑が違うと入らない）。
- ウィンドウ・ダイアログ・通知・音は出さない。通信の失敗は出さない（印も消さない）。手で確かめたときだけ結果を更新の知らせに出す（確認中は 0.5 秒以上）。
- 見つけても自動では取りに行かず、飛ばした版でなければ取りに行く（`autoDownload: false`）。終了のときに黙って入れない（`autoInstallOnAppQuit: false`）。`channel` は代入しない（`allowDowngrade` が true になる）。
- 作業中のチャットの数はコアの `awake` の `running`（install-app と同じ数え方）。
- ［更新して開き直す］は会議の録音のコマンドが終わるまでも待ち、入れ始めたら（Squirrel の確かめの間も）録り始めさせない（動いている録音のコマンドの下で入れ替えない。app が `setRecordingGate` で渡す）。
- 入れる前に、保存していない書きかけを確かめる（`foundation/desktop/leave` の `confirmForUpdate`）。ボタンを押したときは聞き、待っていた作業が終わったあとは聞かずに見て、消えるものがあれば `held` で待つ。控えを残させるのは、ウィンドウを壊す前（`before-quit-for-update` より前）に済ませ、残し終わらなければ入れずに `held` で待つ。捨てるのは入れると決まってから（失敗したら戻す）。
- 作り方は環境変数 `KICKOFF_BUILD_KIND`。知らない値はビルドを止める。

## 落とし穴
- Squirrel の印鑑の確かめは `quitAndInstall` の中。にせものは `error` で届き、アプリは終わらない（`failed` にして Releases へ案内）。
- 開き直す前にウィンドウを聞かずに閉じる（別ウィンドウの閉じ方を聞く部品が、閉じるのを止めるため）。
- メニューの「アップデートを確認…」（メニューバーからも）の「Kickoff について」は、メインが `openRequest` で持ち、画面が `startOpenRequest` で引く。
- テスト: `desktop/*.test.ts`・`ui/*.test.ts`・`core/routes.settings.test.ts`・`@shared/updates/*.test.ts`。
