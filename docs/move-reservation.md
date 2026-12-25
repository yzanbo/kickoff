# 作業場所を移してから送る予約

新しいワークツリーの用意には 1 分近くかかる。待たせず、チャットに「用意して移り、この文を送る」という予約を 1 件置き、裏で進める。タスクの頼むボタン・新しいチャット・見出しのチップと右クリックの 3 つが同じ道を通る。

## 形
- 予約は送信待ちの 1 行（`QueuedMessage.move: MoveReservation`。`@shared/chat/reservation.ts`）。並べ替え・線・保存は送信待ちの仕組みのまま効く。1 つのチャットに 1 件だけ。
- 段階 `stage`: `waiting`（順番待ち）→ `making`（用意している）→ `made`（作り終えた）→ `moved`（移り終えて、文をまだ送っていない）。
- 自分の理由で待つ `wait`: `stopped`（前の作業が途中で止まった）・`failed`（用意に失敗）・`restarted`（起動し直した）・`unsent`（移ったが送れなかった）・`cancelling`（取りやめている途中）。ほかから分かる理由（一時停止・引き継ぎ・信頼）は `QueueState.waiting` から求め、行には持たない。
- 用意に入った予約と、新しいチャットの初めの予約（`new_chat`）は先頭に固定する（`isPinnedRow`）。

## どこが何をするか
| 所 | 持つもの |
|---|---|
| `chat/core/run/machine/reservation.ts`・`reservationEvents.ts` | いつ動くか・待つか・後ろの指示を止めるか（純粋） |
| `chat/core/run/reservations.ts`・`reservedWork.ts` | 裏の用意を始める・止める・終わりを状態へ返す、行の保存、同じ名前の確かめ |
| `chat/core/reservedMover.ts` | 用意・移す・片付けの登録先 `ReservedMover`（chat はワークツリーを知らない） |
| `chat/core/routes/queue.ts` | 進める・やめるルート（`…/reservation/start`・`…/cancel`。`id` が違えば断る） |
| `@shared/chat/reservationView.ts`・`queue/ui/reservation/` | 行の文とボタン（スマホと共通）・Mac の画面の行 |
| `workplaceMove/core/reserved/` | 登録する側: 確かめ `plan.ts`・作って移す `run.ts`・片付け `cleanup.ts`・作りかけの情報 `work.ts` |

## 決まり
- **勝手に元の場所で送らない**: 用意に失敗した・前の作業が止まった・起動し直した予約は、人が答えるまで動かない。起動したときは、一時停止や線に関係なく聞く（`gates.restart` の `reserved`）。
- **やめると元に戻る**: 持っていった変更を先に元の場所へ戻し、戻せたときだけ、作ったままで手の入っていないワークツリーとブランチを消す。戻せなければ残して知らせる。もとからあったブランチは消さない（`MoveWork.how`）。
- 行を外す保存と、印を登録した機能の戻し（`ChatQueueGate.onCancelled`）は 1 つのトランザクションで書く。
- 会話を写し始めたら（`locked`）取り消せない。アプリの終了では片付けず、行も段階もそのまま残す（次の起動で人に聞く）。
- 予約の後ろの指示は、予約をやめた・失敗したときに止める（移った先のつもりで書いた指示を、元の場所で動かさない）。
- しまう・消す・巻き戻すは `requireNoWork`、ほかのプロジェクトへ移すのは `requireNoReservation`、プロジェクトごとの操作は `addChatLock` が断る。先に取りやめるなら、トランザクションに入る前に `cancelReservations` を待つ。
- 移り終えていない新しいチャットからは、子チャット・分岐を始めない（`requirePlaced`。まだ本体を指しているため）。
- 予約のブランチと移す先は `moveBases` が守る（元のブランチ・移す先のワークツリーを消せない）。元のコミットの参照は、待っている予約の分を残す（`dropCarryBackups` の `inUse`）。
- 控えに戻したら、作りかけの情報を捨てて待つ（`pauseOutboxes`）。開発版には予約の残る送信待ちを写さない（`devData.ts`）。
- 予約が前の指示を追い越すとき（［移って始める］・並べ替え）は「前の n 件は、移った先で動きます」、予約の後ろの指示を先に送るときは「移る前の場所で動きます」と確かめる（`guardReservation`）。別の指示が作業中の間は、進めるボタンを押せない。
- 持っていったファイルは、区切り `workplace_moved` の `carried_files` に残して会話に出す。
- 画面へ出す行は `publicRow` を通す（作りかけの情報と、照らし合わせの印の中身を落とす）。
