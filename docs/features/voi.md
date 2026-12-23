# VOI 音声入力

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## マイク・音声モード・設定
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| VOI-001 | 話して入力欄に入れる | voice | M |
| VOI-002 | 録音中に送ると起こした文で送る | composer | M |
| VOI-003 | 失敗したら録った音声で起こし直す | voice | M |
| VOI-004 | 使うマイクと話す言語を選ぶ | voice | M |
| VOI-005 | 質問の「その他」・送信待ちの書き直しでも使う | voice | M |
| VOI-006 | 話し終えたら送る・入力欄に入れる | voice | M |
| VOI-007 | AI の返答を読み上げる | voice | M |
| VOI-008 | 読み上げに話しかけて止める | voice | M |
| VOI-009 | 新しいチャットから続ける | voice | T:voiceHandoff |
| VOI-010 | 音声入力をオン・オフする | voice | M |
| VOI-011 | 文字起こしの方法を選ぶ | voice | T:voice/routes |
| VOI-012 | whisper の準備とモデルを入れる | voice | T:voice/routes |
| VOI-013 | macOS の音声認識で起こす | voice | M |
| VOI-014 | OpenAI で起こす | voice | T:voice/routes |
| VOI-015 | 読み上げのこの Mac の声と速さを選ぶ | voice | M |
| VOI-028 | 設定と音声モード中のチャット欄で、自動読み上げをオン・オフする | voice | T:voice/routes,voiceSession,M |

## 会議の録音（一部）
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| VOI-016 | 会議の録音の方法・言語・モデルを選び、録り始められるかを見る | meetingRecording | T:meetingRecording/routes |
| VOI-017 | 時刻付きで起こす（whisper は語ごと・macOS は時間の範囲） | voice | T:timed |
| VOI-018 | 録音中の終了（⌘Q は聞く・Mac の終了は保存・更新とシグナルは続く） | meetingRecording | T:recorderModel,M |
| VOI-019 | ノートの欄から会議の録音を始め、録る音を選ぶ（前回の音・モデルを落とす前のライセンスの案内・録音ごとのフォルダに保存） | meetingRecording | T:sourceModel,notePlace,routes.notes,M |
| VOI-020 | 録音のノートの上の行（録音中・話者の分析中・分けられた・分けられなかった・途中で止まったを色で分け、閉じると小さな表示。見るだけ・AI でまとめる。分析中に送った指示は済むまで待ち、件数を出す。ノートの一覧にも録音中・分析中の印） | meetingRecording | T:bannerModel,rowMarkModel,noteQueue,noteRecordings,routes.noteWait,routes.noteWaitEnd,routes.seen,M |
| VOI-021 | 時刻のリンクで音声を鳴らし、鳴っている行に印を付ける | notes | T:noteAudioModel,M |
| VOI-022 | 話者に名前を付け、人数を入れて分け直す（macOS 15 以上） | meetingRecording | T:speakersModel,routes.recording |
| VOI-023 | 後からの書き込みを開いている編集と閉じている間の書きかけに当てる（⌘S・⌘Z とぶつからない） | meetingRecording | T:routes.recording,M |
| VOI-024 | ⌘K の「会議の録音を始める」（置き場所ごと）・「止める」とキー | meetingRecording | T:paletteModel |
| VOI-025 | メニューバーの「会議の録音を始める」（置き場所の入れ子のメニュー）と録音中の行 | meetingRecording | T:menuModel,places |
| VOI-026 | ほかのアプリの上でも効くキー（設定の欄とショートカットの一覧で変える） | meetingRecording | T:hotkeyModel,shortcutsModel |
| VOI-027 | 話者分離のライセンスの一覧 | meetingRecording | M |
