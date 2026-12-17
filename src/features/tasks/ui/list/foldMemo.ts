// タスクの一覧のまとまりの一時的な開きと押して畳んだ印の覚え（ウィンドウごとに 1 つ）と、新しいチャットが見えたときの作り直し。
// 一覧が描かれていない間（1 件の画面・ほかの画面・閉じたツールパネル）も作り直すので、殻（appHosts）で見えているチャットを追う
import { useEffect } from "react";
import { useRoute } from "@/foundation/ui/navigation/router";
import { useMainRoute } from "@/foundation/ui/navigation/useMainWindowRoute";
import type { AppHost } from "@/foundation/ui/shell/points";
import { createCell } from "@/foundation/ui/store";
import { inToolPanelWindow } from "@/features/projects/ui";
import { useDraggingTask } from "@/features/tasks/ui/taskDrag";
import { EMPTY_FOLD_MEMO, rebuildFoldMemo, type FoldMemo } from "./foldModel";
import { useVisibleChatIdsOf } from "./useTaskHighlight";

/** このウィンドウの覚え（ui:fold にも設定にも入れない。ウィンドウを閉じる・読み込み直すと消える。書くのは一覧の effect と押したときと、ここ） */
export const foldMemo = createCell<FoldMemo>(EMPTY_FOLD_MEMO);

/**
 * 見えているチャットに新しいチャットがあれば覚えを作り直す（rebuildFoldMemo。一覧も描く時点で同じ作り直しをするので、どちらが先でも同じ覚えになる）。
 * タスクの行を運んでいる間は作り直さず、運び終えたら、そのとき見えているチャットで決める（一覧と同じ。並びがずれて落とす先が変わらないように）
 */
function useRebuildFoldMemo(centerId: number | null): void {
  const key = useVisibleChatIdsOf(centerId).join(",");
  const dragging = useDraggingTask() !== null;
  useEffect(() => {
    if (dragging) return;
    const ids = key === "" ? [] : key.split(",").map(Number);
    foldMemo.set((memo) => rebuildFoldMemo(memo, ids));
  }, [key, dragging]);
}

function useInMainWindow(): void {
  const route = useRoute();
  useRebuildFoldMemo(route.name === "chat" ? route.chatId : null);
}

/**
 * 別ウィンドウ: 殻は RouteContext の外なので、メインのウィンドウの URL を自分で受ける。覚えを使うのはツールパネルの別ウィンドウだけ
 * （画面だけの別ウィンドウは一時的に開かない）なので、ほかの別ウィンドウでは追わない（チャットを渡さなければ右の欄も読まない）
 */
function useInPopout(): void {
  const route = useMainRoute();
  useRebuildFoldMemo(inToolPanelWindow() && route.name === "chat" ? route.chatId : null);
}

export const foldMemoHosts: AppHost[] = [
  { id: "tasks.foldMemoMain", windows: "main", useEffect: useInMainWindow },
  { id: "tasks.foldMemoPopout", windows: "popout", useEffect: useInPopout },
];
