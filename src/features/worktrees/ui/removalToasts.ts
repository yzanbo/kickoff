// ワークツリーを消している間の 1 つのトースト（ウィンドウごと）。画面から消し始めたら「消しています…」を出し、すぐ済ませる手順の応答と後片付けの知らせ（SSE worktree_cleanup）で
// 同じトーストの文を替えていく。応答と知らせは別の道で届くので、どちらが先でもよいように、消しているワークツリー（プロジェクトとフォルダ）ごとに覚える
// （重ねて消す頼みはコアが 409 で断るので、同じフォルダの消し方は同時に 1 つだけ）。GitHub 側のブランチだけの後片付けは、フォルダがないので後片付けの ID で覚える
import { cleanupSubjectOf, type CleanupSubject, type WorktreeCleanupEvent, type WorktreeCleanupJob } from "@shared/worktrees/cleanup";
import { alert } from "@/foundation/ui/kit/ask";
import { showProgressToast, showToast, type ProgressToast } from "@/foundation/ui/kit/toast";
import { cleanupBusyText, cleanupUnknownText, cleanupView, removedText, removingText } from "./removalToastModel";

/** トーストとダイアログの出し方（テストは偽物を渡す） */
export interface RemovalToastDeps {
  progress(message: string): ProgressToast;
  notify(message: string): void;
  fail(title: string, message: string): void;
}

/** 消し始めた 1 件（removed: すぐ済ませる手順が済んだ。cleanupId がなければ「消しました」/ failed: すぐ済ませる手順で消せなかった） */
export interface RemovalHandle {
  removed(cleanupId: string | null): void;
  failed(title: string, message: string): void;
}

interface Entry {
  toast: ProgressToast;
  subject: CleanupSubject;
  /** removing = すぐ済ませる手順の応答を待っている / cleanup = 後片付けの文に替えた（応答が後から届いても文を戻さない） */
  phase: "removing" | "cleanup";
}

export function createRemovalToasts(deps: RemovalToastDeps) {
  const entries = new Map<string, Entry>();
  /** 応答で「消しました」を出し終えたもの（あとから届く知らせ removed で 2 回出さない） */
  const answered = new Set<string>();
  const folderKey = (projectId: number, path: string) => `${projectId}\n${path}`;
  const keyOf = (job: Pick<WorktreeCleanupJob, "id" | "project_id" | "path">) => (job.path === null ? job.id : folderKey(job.project_id, job.path));
  return {
    /** 画面から消し始めた（決めた直後。トースト「消しています…」を出す） */
    begin(projectId: number, path: string, name: string): RemovalHandle {
      const key = folderKey(projectId, path);
      const subject: CleanupSubject = { kind: "worktree", name };
      answered.delete(key);
      // 後片付けの途中のものを重ねて頼んだときは、コアが 409 で断るので、断られたら前のものの見せ方に戻す
      const previous = entries.get(key);
      const entry: Entry = { toast: deps.progress(removingText(subject)), subject, phase: "removing" };
      entries.set(key, entry);
      const mine = () => entries.get(key) === entry;
      return {
        removed(cleanupId) {
          // 後片付けの知らせが先に済ませていれば何もしない
          if (!mine()) return;
          if (cleanupId === null) {
            entries.delete(key);
            answered.add(key);
            entry.toast.done(removedText(subject));
          } else if (entry.phase === "removing") {
            entry.phase = "cleanup";
            entry.toast.update(cleanupBusyText(subject, null, null));
          }
        },
        failed(title, message) {
          if (mine()) {
            if (previous) entries.set(key, previous);
            else entries.delete(key);
          }
          entry.toast.close();
          deps.fail(title, message);
        },
      };
    },
    /** 後片付けの知らせ（このウィンドウに出すものだけ渡す。トーストがなければ作る = 頼んだウィンドウを閉じていた・AI の後始末・読み込み直した） */
    receive(e: WorktreeCleanupEvent) {
      const key = keyOf(e);
      const entry = entries.get(key);
      const subject = entry?.subject ?? cleanupSubjectOf(e);
      const view = cleanupView(e, subject);
      if (view.kind === "busy") {
        if (entry) {
          entry.phase = "cleanup";
          entry.toast.update(view.text);
        } else entries.set(key, { toast: deps.progress(view.text), subject, phase: "cleanup" });
        return;
      }
      entries.delete(key);
      if (view.kind === "done") {
        if (entry) entry.toast.done(view.text);
        // このウィンドウで始めた消去は、応答で「消しました」を出し終えている
        else if (e.state === "removed" && answered.delete(key)) return;
        else deps.notify(view.text);
        return;
      }
      entry?.toast.close();
      deps.fail(view.title, view.message);
    },
    /**
     * SSE をつなぎ直したとき: 後片付けの文に替えたトーストのうち、もう動いていない後片付け（切れていた間に済んだ・失敗した）のものを閉じる。
     * 一覧を頼む前に後片付けの文だったものだけを見る（その後片付けはもうコアが覚えているので、一覧になければ終わっている。頼んだあとに始まったものは一覧に間に合わないことがある）
     */
    async resync(running: () => Promise<WorktreeCleanupJob[]>): Promise<void> {
      const before = [...entries].filter(([, entry]) => entry.phase === "cleanup");
      if (before.length === 0) return;
      const jobs = await running().catch(() => null);
      if (!jobs) return;
      const live = new Set(jobs.map(keyOf));
      for (const [key, entry] of before) {
        if (entries.get(key) !== entry || live.has(key)) continue;
        entries.delete(key);
        entry.toast.done(cleanupUnknownText(entry.subject));
      }
    },
  };
}

/** このウィンドウのトースト */
export const removalToasts = createRemovalToasts({
  progress: (message) => showProgressToast(message),
  notify: (message) => showToast(message),
  fail: (title, message) => void alert(title, message),
});
