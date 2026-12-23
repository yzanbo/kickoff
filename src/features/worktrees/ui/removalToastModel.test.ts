import assert from "node:assert/strict";
import { test } from "vitest";
import { cleanupSubjectOf, cleanupSubjectText, type CleanupSubject, type WorktreeCleanupEvent, type WorktreeCleanupJob, type WorktreeCleanupStep } from "@shared/worktrees/cleanup";
import { cleanupBusyText, cleanupFailure, cleanupView, leftoversDialog, restoreText, showsHere } from "./removalToastModel";

const job: WorktreeCleanupJob = { id: "c1", project_id: 1, path: "/r-worktrees/feat-x", branch: "feat-x", window_id: null, steps: ["docker", "pull"] };

const subject: CleanupSubject = { kind: "worktree", name: "feat-x" };

test("呼び方: 名前はブランチ、ブランチのないワークツリーはフォルダの名前。フォルダがなければ、GitHub 側を消す手順があるかで分ける", () => {
  const text = (path: string | null, branch: string | null, steps: WorktreeCleanupStep[] = []) => cleanupSubjectText(cleanupSubjectOf({ path, branch, steps }));
  assert.equal(text("/r-worktrees/x", "feat-x"), "ワークツリー「feat-x」");
  assert.equal(text("/r-worktrees/detached", null), "ワークツリー「detached」");
  assert.equal(text(null, "feat-x", ["remote"]), "GitHub 側のブランチ「feat-x」");
  assert.equal(text(null, "feat-x"), "ブランチ「feat-x」");
});

test("後片付けの間の文: 外付けのディスクから写す手順だけ割合を出す（割合がまだなければ出さない）", () => {
  assert.equal(cleanupBusyText(subject, "pull", null), "ワークツリー「feat-x」の後片付けをしています…");
  assert.equal(cleanupBusyText(subject, "trash_copy", 0.4), "ワークツリー「feat-x」をゴミ箱へ移しています…（40%）");
  assert.equal(cleanupBusyText(subject, "trash_copy", null), "ワークツリー「feat-x」をゴミ箱へ移しています…");
  assert.equal(restoreText("ワークツリー feat-x", 0.257), "「ワークツリー feat-x」をゴミ箱から戻しています…（25%）");
});

test("後片付けの知らせの見せ方: 始まり・進み具合は回る印のまま、済んだら「片付けました」、失敗はダイアログ", () => {
  const view = (e: WorktreeCleanupEvent) => cleanupView(e, subject);
  assert.deepEqual(view({ ...job, state: "started" }), { kind: "busy", text: "ワークツリー「feat-x」の後片付けをしています…" });
  assert.deepEqual(view({ ...job, state: "progress", step: "trash_copy", progress: 0.5 }), { kind: "busy", text: "ワークツリー「feat-x」をゴミ箱へ移しています…（50%）" });
  assert.deepEqual(view({ ...job, state: "done" }), { kind: "done", text: "ワークツリー「feat-x」を片付けました" });
  const failed = view({ ...job, state: "failed", errors: [{ step: "pull", message: "手元に変更があります" }] });
  assert.equal(failed.kind, "failed");
  assert.equal(failed.kind === "failed" && failed.title, "本体を最新にできませんでした");
});

test("後片付けの失敗のダイアログ: 1 つなら手順ごとの見出し、いくつもならまとめた見出し。理由と、あとから済ませる方法を手順の順に", () => {
  assert.equal(cleanupFailure(subject, [{ step: "docker", message: "x" }]).title, "コンテナとデータを消せませんでした");
  assert.equal(cleanupFailure(subject, [{ step: "remote", message: "x" }]).title, "GitHub 側のブランチを消せませんでした");
  assert.equal(cleanupFailure(subject, [{ step: "trash_copy", message: "x" }]).title, "ゴミ箱へ写せませんでした");
  const both = cleanupFailure(subject, [
    { step: "pull", message: "手元に変更があります" },
    { step: "docker", message: "Docker が動いていません" },
  ]);
  assert.equal(both.title, "ワークツリーの後片付けの一部ができませんでした");
  // GitHub 側のブランチだけなら、消したものはない
  assert.match(cleanupFailure({ kind: "remote_branch", name: "feat-x" }, [{ step: "remote", message: "x" }]).message, /^GitHub 側のブランチ「feat-x」を片付けられませんでした。\n/);
  assert.equal(
    both.message,
    [
      "ワークツリー「feat-x」は消しましたが、後片付けのうち次のことができませんでした。",
      "",
      "・本体を最新にする: 手元に変更があります",
      "・コンテナとデータを消す: Docker が動いていません",
      "",
      "コンテナとデータは、Docker の画面から消せます。",
      "本体を最新にするには、本体の手元の変更を片付けてから、本体のフォルダで git pull を流してください。",
    ].join("\n"),
  );
});

test("前の終了で打ち切った後片付け: ワークツリーごとにできなかった手順、本体の pull ならやり直し方", () => {
  const { title, message } = leftoversDialog([
    { id: "a", project_id: 1, path: "/r-worktrees/feat-x", branch: "feat-x", steps: ["pull"], created_at: "2026-12-04T00:00:00Z" },
    { id: "b", project_id: 1, path: "/r-worktrees/old", branch: null, steps: ["remote"], created_at: "2026-12-04T00:00:00Z" },
  ]);
  assert.equal(title, "前回の終了で、ワークツリーの後片付けが終わりませんでした");
  assert.match(message, /ワークツリー「feat-x」\n・本体を最新にする\nワークツリー「old」\n・GitHub 側のブランチを消す/);
  assert.match(message, /GitHub 側のブランチは、GitHub の画面から消せます。\n本体を最新にするには、本体のフォルダで git pull を流してください。$/);
  // 打ち切りは時間切れなので、失敗のときの「手元の変更を片付けてから」は添えない
  assert.doesNotMatch(message, /手元の変更/);
});

test("出すウィンドウ: 頼んだウィンドウだけ。メインのウィンドウは、頼んだウィンドウがない・閉じていたときにも出す（二重に出さない・どこにも出さないことがない）", () => {
  const main = { id: "main", main: true };
  const popout = { id: "/popout/side?project=1", main: false };
  const open = (id: string) => id === "/popout/side?project=1";
  const closed = () => false;
  // 別ウィンドウで頼んだ: 開いていれば別ウィンドウだけ、閉じていればメインのウィンドウだけ
  assert.deepEqual([showsHere(popout.id, popout, open), showsHere(popout.id, main, open)], [true, false]);
  assert.deepEqual([showsHere(popout.id, main, closed)], [true]);
  // メインのウィンドウで頼んだ・AI の後始末（null）はメインのウィンドウだけ
  assert.deepEqual([showsHere("main", main, open), showsHere("main", popout, open)], [true, false]);
  assert.deepEqual([showsHere(null, main, open), showsHere(null, popout, open)], [true, false]);
});
