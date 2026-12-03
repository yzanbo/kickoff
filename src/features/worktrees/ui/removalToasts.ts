// ワークツリーを消している間の 1 つのトースト（窓ごと）。画面から消し始めたら「消しています…」を出し、すぐの段の応答と後片付けの知らせ（SSE worktree_cleanup）で
// 同じトーストの文を替えていく。応答と知らせは別の道で届くので、どちらが先でもよいように、消しているワークツリー（プロジェクトとフォルダ）ごとに覚える
// （重ねて消す頼みはコアが 409 で断るので、同じフォルダの消し方は同時に 1 つだけ）
import type { WorktreeCleanupEvent } from "@shared/worktrees/cleanup";
import { alert } from "@/foundation/ui/kit/ask";
import { showProgressToast, showToast, type ProgressToast } from "@/foundation/ui/kit/toast";
import { cleanupName, cleanupView, removedText, removingText, cleanupBusyText } from "./removalToastModel";

/** トーストとダイアログの出し方（テストは偽物を渡す） */
export interface RemovalToastDeps {
  progress(message: string): ProgressToast;
  notify(message: string): void;
  fail(title: string, message: string): void;
}

/** 消し始めた 1 件（removed: すぐの段が済んだ。cleanupId がなければ「消しました」/ failed: すぐの段で消せなかった） */
export interface RemovalHandle {
  removed(cleanupId: string | null): void;
  failed(title: string, message: string): void;
}

interface Entry {
  toast: ProgressToast;
  name: string;
  /** removing = すぐの段の応答を待っている / cleanup = 後片付けの文に替えた（応答が後から届いても文を戻さない） */
  phase: "removing" | "cleanup";
}

export function createRemovalToasts(deps: RemovalToastDeps) {
  const entries = new Map<string, Entry>();
  const keyOf = (projectId: number, path: string) => `${projectId}\n${path}`;
  return {
    /** 画面から消し始めた（決めた直後。トースト「消しています…」を出す） */
    begin(projectId: number, path: string, name: string): RemovalHandle {
      const key = keyOf(projectId, path);
      // 後片付けの途中のものを重ねて頼んだときは、コアが 409 で断るので、断られたら前のものの見せ方に戻す
      const previous = entries.get(key);
      const entry: Entry = { toast: deps.progress(removingText(name)), name, phase: "removing" };
      entries.set(key, entry);
      const mine = () => entries.get(key) === entry;
      return {
        removed(cleanupId) {
          // 後片付けの知らせが先に済ませていれば何もしない
          if (!mine()) return;
          if (cleanupId === null) {
            entries.delete(key);
            entry.toast.done(removedText(name));
          } else if (entry.phase === "removing") {
            entry.phase = "cleanup";
            entry.toast.update(cleanupBusyText(name, null, null));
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
    /** 後片付けの知らせ（この窓に出すものだけ渡す。トーストがなければ作る = 頼んだ窓を閉じていた・AI の後始末・読み込み直した） */
    receive(e: WorktreeCleanupEvent) {
      const key = keyOf(e.project_id, e.path);
      const entry = entries.get(key);
      const view = cleanupView(e, entry?.name ?? cleanupName(e.branch, e.path));
      if (view.kind === "busy") {
        if (entry) {
          entry.phase = "cleanup";
          entry.toast.update(view.text);
        } else entries.set(key, { toast: deps.progress(view.text), name: cleanupName(e.branch, e.path), phase: "cleanup" });
        return;
      }
      entries.delete(key);
      if (view.kind === "done") {
        if (entry) entry.toast.done(view.text);
        else deps.notify(view.text);
        return;
      }
      entry?.toast.close();
      deps.fail(view.title, view.message);
    },
  };
}

/** この窓のトースト */
export const removalToasts = createRemovalToasts({
  progress: (message) => showProgressToast(message),
  notify: (message) => showToast(message),
  fail: (title, message) => void alert(title, message),
});
