# CAND タスク候補

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。決まりは `docs/tasks.md` と `docs/task-screen.md`。

## 一覧の操作
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CAND-001 | 右上とフォルダの行のボタン・行と空いている所の右クリックで、新しいタスク候補・フォルダを作る | tasks | T:tasks/routes,routes.candidateFolders,E:candidate-names,M |
| CAND-002 | フォルダの名前を変える・消す（中の候補ごとゴミ箱） | tasks | T:routes.candidateFolders,M |
| CAND-005 | 仮の名前（重なれば番号）ですぐ作り、一覧の行で名前を書く。Enter で決めた候補は .md を開き、中に作ったフォルダは開いたままにする | tasks | T:candidateNumbering,candidateEditModel,pointerPress,E:candidate-names,candidate-open-document,M |
| CAND-006 | 候補・フォルダの名前を行で変える。状態・記録・開閉が付いていき、同じ名前なら書き直す | tasks | T:tasks/routes,candidateEditModel,candidateActions,candidateMoveModel,foldModel,candidateFoldFollow,E:candidate-open-document,M |
| CAND-004 | フォルダは入れ子で、フォルダが先・名前の順に並べる。フォルダの件数は中のフォルダの分も含む | tasks | T:boardModel,M |
| CAND-003 | 候補を完了・取消にする、候補に戻す、ゴミ箱に入れる | tasks | T:tasks/routes,boardModel,M |
