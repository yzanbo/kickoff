# ブランチの記録（`tasks/core/branches`）

タスクのチャットが使ったワークツリーのブランチを覚える。チャットが離れたあとも、残ったワークツリーとブランチを片付けられるようにするため。受け入れ: `TSK-066`。

## 地図
- `recorder.ts`: 記録する関数（どこから呼んでも同じ）。`turnPart.ts`: 作業の始めと終わりに呼ぶ contributor
- `recordModel.ts`: 書き替えの決まり（`nextRecord`）と、記録した先といまの先の違い（`driftOf`）。`reads.ts`: Git の読み取り（通信しない）
- 表は `task_branches`（店 `db/taskBranches.ts`）。控えの `branches` にも書く

## 決まり
- 記録できなくても、呼んだ操作は止めない（投げずにログ）。`afterTurn` で投げると、終わった作業が失敗になる。
- タスクと作業場所は、呼ばれたその場で決める（待たずに呼んだあとすぐにつなぎ替えても、別のタスクに付けない）。
- 先・追いかけ先は本体のリポジトリから読む（フォルダがなくても読める）。読めなければ名前だけを記録し、前の値を消さない。
- 残っているか・消したかは持たない（Git と GitHub を見れば分かる）。リモートの URL も持たない（トークンが入っていることがある。`gitHubRepoKey`）。
- 本体のフォルダを別のリポジトリに変えたときも `onMoved` を通る。移る前の分は `sameRepo` のときだけ記録する（名前と先が別のリポジトリの行になるため）。
- ワークツリーかブランチを消す直前（`onBeforeRemove`）だけは待つ（上限 3 秒）。同じ名前の記録があるほかのタスクは、続きの作業（`same`・`added`）のときだけ書き替える。

## 変えるとき
- タスクのチャットが増える道・作業場所が変わる道を足したら、`recordChat`・`recordTask` を呼び、`src/app/core/scenarios/taskBranches.test.ts` に足す。
- テスト: `recordModel`・`reads`・筋書き `taskBranches`。
