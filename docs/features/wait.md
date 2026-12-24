# WAIT タスクの完了待ち

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。決まりは `docs/task-waits.md`。

## 保存とコア
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| WAIT-001 | タスクに、ほかのタスクの完了待ちを付ける・外す・理由を直す（状態は変えない。1 つでもだめなら全部変えない。自分・完了・取消・待ち合いは断る。完了・取消のタスクは外すだけ） | tasks | T:tasks/waits,routes.waits |
| WAIT-002 | 相手の状態・名前が変わる・消える・戻ると、待つ側のタスクとチャットが新しくなる | tasks | T:routes.waits |
| WAIT-003 | 相手がすべて完了すると「✓ 待ちが終わりました」が付き、押したウィンドウに終わったタスクが返る。相手が作業に戻ると隠れ、完了に戻るとまた出る。待ちを変えた・実装を始めた・完了や取消・自分で開いたら消える | tasks | T:waitModel,routes.waitsEnded,start.inChat |
| WAIT-004 | 控えに書き、取り込むと戻る（版 5 までは待ちなし。入れられない待ちは落として記録とお知らせに出す） | tasks | T:backup,routes.importWaits,pendingModel |

## AI
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| WAIT-005 | AI が `edit_task` の `add_waits`・`remove_waits` で付ける・外す（まとめて・1 つでもだめなら変えない・ほかのプロジェクトは承認を聞く） | tasks | T:tools.waits,shared/tasks/tools |
| WAIT-006 | 文脈・`read_task`・`list_tasks` に完了待ちを出し、実装を始める前に 1 回聞くこと・頼まれるまで `main` に入れないことを伝える | tasks | T:tools.waits,aiTextTables,M |
