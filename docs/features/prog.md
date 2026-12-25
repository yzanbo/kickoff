# PROG タスクの作業の進み（行の背景の青）

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。決まりは `docs/task-progress.md`。

| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PROG-001 | タスクの一覧の行の背景に、レビュー中・修正中・実装中だけ、左から進んだ割合まで薄い青を塗る（0 でも細く塗る。右の数と乗せた文は残し、読み上げは「実装 1 のステップ 6/9」） | tasks | T:tasks/steps,taskRowModel,M |
| PROG-002 | 作業を頼まれたチャットの行にも、同じ数で同じ青を塗る（サイドバーと上の要対応・状態ごとの一覧・タブのまとまりの一覧・ボードのカードとリスト）。チェックを付けると進み、割合を出さない状態になる・頼まれたチャットが替わる・ゴミ箱に入ると消える | tasks | T:chat/chatProgress,tasks/core/chatProgress,progressCounts,progressWatch,routes.progress,chatItemProps,useBoardCards,M |
| PROG-003 | 作業しているのが子チャットで、その行が出ていなければ、出ているいちばん近い先祖の行に塗り、「子チャットの作業: 」と言う。サイドバーでは、閉じている「子チャット」「アーカイブ済み」の開閉の行に塗る | sidebar | T:rowTableModel,chat/chatProgress,M |
| PROG-004 | スマホのチャットの一覧の行にも塗る（数は出さず読み上げで言う。進みを知らない本体では出ない） | mobile | T:chat/chatProgress,M |
