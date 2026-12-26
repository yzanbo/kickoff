# ゴミ箱（`features/trash`）

3 日は戻せる（OS のゴミ箱とは別）。

## 地図

| ファイル | 中身 |
|---|---|
| `core/service.ts`・`holder.ts` | `TrashService`（入れる `putPath` / `addRecord` / 写し `putCopy` / フォルダ `putFolder`・種類の扱い `registerKind(def)`・置き場 `placeOf`）。覚え書きは表 `trash_items`（`details` の形は `TrashDetailsByKind`） |
| `core/purger.ts`・`purgeForStorage.ts` | 本当に消す 1 つの道 `purge`（終了で止める・まとめて消す）・ストレージから |
| `core/command.ts`・`core/inbox.ts` | AI の kickoff-trash（自分で置き場に書き、`importInbox` が取り込む） |
| `ui/` | 画面（地図は `ui/AGENTS.md`） |

種類を登録するのは `@/features/chat/core/sessions/`（`chatTrashKinds`・`projectTrashKind`・`sessionTrashKind`）・worktrees（`core/trash.ts` は中身も戻す `ownsFiles`・`core/branchTrash.ts`）・git（`core/resetTrash.ts`）・notes（`ai_hidden_note`。置き場は `_ai-hidden/.trash`）。取り決めは `@shared/trash/contract.ts`（持ち主のない会話記録は chat が受ける）。

AI が入れたものの元の場所の引き当て `addOriginResolver` は projects（本体）とノート、取り込んだあと `addImportHook` はノートが登録する。

## 決まり

- 入れた時刻は片付けと同じサービスの時計で付ける。種類の `purge` は、消した・外した（使われていた）・残した（理由 `SESSION_KEPT_REASONS`）を返せる。残した行は次の片付けで試し直し、順番と打ち切りは `purgeEach` で種類が決める。まとめて消す順番待ちも、戻すのは 409。
- チャット・プロジェクトは行を残して読み取りから外すだけ。本当に消すとき（`purgeChatsOf`）は、記録が欠ける前に AI の会話と添付の候補を集め、消したあと使われていないものだけ消す。
- チャットの記録は少しずつ消す（`events.purgeBatch`。1 回の DELETE ではコアが止まる）。消し始める直前に `purge_started_at` を書き（フォルダも）、ある行は戻さず（409）・一覧に出さず、次の片付けが日数に関わらず続きから消す。先に別の行に入れたものも一緒に消える（`purgedAlong`。子孫 `nested_chats`・プロジェクト `project_items`）。
- 同じフォルダのプロジェクトがゴミ箱にあるうちは、作る・取り込む・フォルダの変更を 409。API は端末に開かない。
- 消したら `showTrashedToast` で知らせる。
- 戻すとき元の場所に同じ名前があれば上書きせず、別の名前で戻すか聞く。戻す前に断るのは `whileRestoring`。置き場は `placeOf`（種類の `dirOf` か `details.place`。取り込みは trash/ だけ）。`putFolder` は名前の変更だけで移し、失敗したら全部戻す。
- 完全に消すときは確認する（文は `@shared/trash/purgeNotes`）。まとめて消すのは見せた ID だけ。

## 落とし穴

- DB を控えに戻したあと（`core/afterRestore.ts`）は、覚え書きのないものをよけ、中身のない覚え書きを外すまで、片付けと取り込みを止める（`held`）。種類ごとの置き場はその中でよけ、置き場の外（外付け）は場所だけ知らせる（`repairSources`）。
- AI の kickoff-trash は画面を通らずに入れ、コアが一覧を読むときに取り込む（守りは `src/features/guard/AGENTS.md`）。店は SSE `trash` とウィンドウに戻ったとき取り直す。
- 会話記録（`session`）は `chat` の `sessions/AGENTS.md`。`in_place` の行は、会話が AI の置き場にあり、消せなければ理由を付けて残る。覚えていない会話記録はターミナルの分も混ざるので、自動では入れない。
- 片付けの途中に頼まれたら、終わってから流し直す。
- テスト: `core/routes.trash.test.ts`（`trashBin`・`trashClock`）。
