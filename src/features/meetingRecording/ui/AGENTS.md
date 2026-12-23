# 会議の録音の画面（`features/meetingRecording/ui`）

ノートの欄の「会議の録音を始める」・録音のノートの上の行・話者の名前の欄・⌘K の行・設定の「会議の録音」。

## 地図

| ファイル | 中身 |
|---|---|
| `store.ts`・`statusModel.ts`・`api.ts` | 状態の店（SSE の `meeting_recording` で直す）・ノートごとの録音 `useNoteRecordings` |
| `recordingActions.ts` | 始める（準備が足りなければ設定へ案内）・止める・続ける・続きを録る・起こし直す・見終えた・許可を開く |
| `notes/noteAddon.ts` | notes の `noteAddons` の実装（`RecordButton`・`RecordingBanner`・`useNote`・`settled`・組の音声 `companionOf`） |
| `notes/RecordButton`・`sourceModel` | 欄の見出しのボタンと録る音のメニュー |
| `notes/RecordingBanner`・`BannerMain`・`BannerAlerts`・`bannerModel` | 上の行（いまの様子 = 赤・青・緑・黄・小さな表示と、気づいてほしい黄色の行）と書かせない間 `lockOf` |
| `notes/SpeakerNamesDialog`・`speakersModel` | 話者の名前（続きを録ったノートは録音ごと）・声の見本・人数を入れて分け直す |
| `palette/commands.ts`・`paletteModel` | ⌘K の「会議の録音を始める」（置き場所ごと）・「止める」 |
| `settings/` | 設定の節・キー `HotkeyField`（`hotkeyModel`・`hotkeyText`） |
| `LicenseList`・`LicensesDialog` | ライセンスの一覧 |

## 決まり

- 置き場所の呼び名は `@shared/meetingRecording/places`（メニューバーと同じ）。
- 録音中はどの入口も「止める」だけ（録音は同時に 1 つ）。`available` が false の起動ではボタンも ⌘K の行も出さない。
- 録る音は前回（まだなければ「Mac の音すべて」。⌘K・キーも同じ）を選んでおき、前回のアプリが動いていなければ「起動を待ちます」の行を足す。
- 上の行と見るだけの理由は `leadRecording` の録音から。大きな知らせは `result_seen` まで（［閉じる］・まとめる・名前を付ける）。ボタンを置く行は `bannerOf` だけが決め、同じボタンを 2 つ出さない。預かっている件数は chat の `useNoteQueue`。
- 録音中と話者の分析の間は見るだけ（`lockOf`。コアの `addWriteHold` と同じ間）。時刻のリンクは音声をまとめるまで鳴らさない。鳴り終えたら続きの音声へ（`nextAudioOf`）。
- 後からの書き込み（SSE の `meeting_recording_note_op`）は開いている編集へ `onPatch` で渡し、保存・捨てた・当てたら `note-settled` を送る（録音のノートだけ）。閉じている間の書きかけは、開いて conflict で戻したときに `restore`（`ops-after`）で当て直す。
- 「AI でまとめる」はノートのチャットの入力欄に頼み（別ファイルに書く）を入れるだけ（送るのは人）。録音中は出さず、分析中に送ったものはコアが待たせる（案内は `sendWait`）。AI に見せないノートでは出さない。
- 「人数を入れて分け直す」は `can_recount`（macOS 15 以上）のときだけ出す。
- 「続きを録る」は止まった理由と音声があり、済んでいて、ほかで録っていないときだけ。「起こし直す」は `untranscribed` があるときだけ。システム設定の許可の項目を開くのはメイン。
- ⌘K の行の右の置き場所とキーは `paletteTargets`。ショートカットの一覧でキーを付けると、前回の置き場所（AI に見せない欄は除く）に録り始める・止める。ほかのアプリの上でも効くキーは settings の `globalKeyRows` にも出す。
- モデルを落とす前の案内（録る音のメニュー・分け直す欄・分析中の上の行）に、ライセンスの名前と `LicensesDialog` へのつなぎを出す。NVIDIA の表示の文は `NVIDIA_NOTICE` のまま。
