import { useEffect } from "react";
import type { TaskSummary } from "@shared/tasks/types";
import { useFolds } from "@/foundation/ui/hooks/useFold";
import { useCell } from "@/foundation/ui/store";
import { useDraggingTask } from "@/features/tasks/ui/taskDrag";
import { foldMemo } from "./foldMemo";
import { addOpened, foldShownOpen, highlightFoldKeys, pressFold, rebuildFoldMemo } from "./foldModel";

const NO_KEYS: readonly string[] = [];

interface TaskFoldsInput {
  projectId: number;
  /** 開閉を読むまとまりのキー（useFolds。「すべて閉じる / 開く」もこのキーをそろえる。ここにないキーの覚えは読まないだけで消さない） */
  keys: readonly string[];
  searching: boolean;
  /** 画面だけの別ウィンドウ（一時的に開かず、押して畳んだ印も使わない。押したときは覚えに書くだけ） */
  windowed: boolean;
  /** 検索で絞る前のタスク（検索で絞っても開き方を変えない） */
  tasks: readonly TaskSummary[];
  /** いま見えているチャットの ID（覚えを作り直す基準） */
  visible: readonly number[];
  /** 灰色の地を付けるタスクの番号 */
  highlighted: ReadonlySet<number>;
}

/**
 * タスクの一覧のまとまりの開閉: 覚えている開閉（ui:fold）に、目立たせる行のまとまりの一時的な開きと押して畳んだ印（./foldMemo.ts）を重ねる。
 * 見える開閉は foldShownOpen。押したときは、見えている開閉の逆を覚えと印に書く（一時的に開いている見出しを押すと畳む）
 */
export function useTaskFolds({ projectId, keys, searching, windowed, tasks, visible, highlighted }: TaskFoldsInput) {
  const folds = useFolds("tasks", keys);
  const stored = useCell(foldMemo);
  const dragging = useDraggingTask() !== null;
  const visibleKey = visible.join(",");
  // 殻の作り直し（effect）を待たずに、描く時点で作り直した覚えを使う（前のチャットで一時的に開いたまとまりを 1 回余分に開いて描かない）。
  // 行を運んでいる間は、作り直しも新しく開くのも待つ（開いていたまとまりが閉じる・開くと並びがずれて、落とす先が変わる。
  // 落としたあとに、そのとき見えているチャットで作り直すかを決め、落とした先を開く。殻の作り直しも同じく待つ = ./foldMemo.ts）
  const memo = dragging ? stored : rebuildFoldMemo(stored, visible);
  const current = windowed || dragging ? NO_KEYS : highlightFoldKeys(tasks, highlighted, projectId);
  const currentKey = current.join("\n");
  // いま目立たせる行のまとまりを覚えに足す（行が出ていっても、作り直すまで開いたまま）。殻が作り直したら（seen が替わる）足し直す
  useEffect(() => {
    if (currentKey === "") return;
    const ids = visibleKey === "" ? [] : visibleKey.split(",").map(Number);
    foldMemo.set((m) => addOpened(rebuildFoldMemo(m, ids), currentKey.split("\n")));
  }, [currentKey, visibleKey, stored.seen]);

  const isOpen = (key: string, defaultOpen = true): boolean =>
    foldShownOpen({
      searching,
      pressed: memo.pressed.includes(key),
      remembered: folds.isOpen(key, defaultOpen),
      temporary: current.includes(key) || memo.opened.includes(key),
    });
  return {
    /** まとまりが開いて見えるか（検索の間はいつも開く） */
    isOpen,
    /**
     * 見えている開閉を逆にして覚え、畳んだら押して畳んだ印を付ける（開いたら外す）。検索の間に押すと、検索をやめたときにその開閉になる
     * （検索の間はいつも開いて見えるので、何回押しても畳む側）
     */
    toggle: (key: string, defaultOpen = true) => {
      const shown = isOpen(key, defaultOpen);
      folds.set(key, !shown);
      if (!windowed) foldMemo.set((m) => pressFold(rebuildFoldMemo(m, visible), key, shown));
    },
  };
}
