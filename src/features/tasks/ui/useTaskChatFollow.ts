// ツールパネル（本体・ツールパネル別ウィンドウ）のタスク詳細を、チャットの表示選択に合わせて切り替える hook
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { currentChatSelection, knownChat, useChatSelection, useKnownChat } from "@/features/chat/ui";
import { cancelPendingFollow, evaluateTaskFollow, initialTaskFollowState, isFollowIntentValid, type TaskFollowIntent, type TaskFollowState } from "./taskFollowModel";

export interface UseTaskChatFollowOptions {
  /** ツールパネル本体・ツールパネル別ウィンドウだけ true（チャットの右の欄・画面だけの別ウィンドウは false） */
  enabled: boolean;
  /** 利用者に見えているか（閉じたツールパネルは false） */
  visible: boolean;
  projectId: number;
  /** いま表示中のタスク番号（0 = 一覧） */
  open: number;
  /** タスク番号を切り替える */
  switchTo: (number: number) => void;
  /** 切り替え実行時のハンドラ（書きかけ確認など。省けばそのまま switchTo を呼ぶ） */
  onIntent?: (intent: TaskFollowIntent, signal: AbortSignal, isValid: () => boolean) => Promise<unknown> | void;
}

/**
 * チャットの表示選択を監視し、表示中の同一プロジェクトの別タスク詳細だけを切り替える。
 * 返す cancelFollow は、利用者の手動選択や明示的な開く依頼のときに呼び、古い読み込み結果や確認をキャンセルする
 */
export function useTaskChatFollow({ enabled, visible, projectId, open, switchTo, onIntent }: UseTaskChatFollowOptions): { cancelFollow: () => void } {
  const selection = useChatSelection();
  // マウント時にすでにあった過去の選択では切り替えない（描く中では state だけを読む）
  const [settledSeq, setSettledSeq] = useState(() => selection?.seq ?? 0);
  const stateRef = useRef<TaskFollowState | null>(null);
  const confirmAbortRef = useRef<AbortController | null>(null);
  const latest = useLatest({ visible, projectId, open });

  const abortConfirm = () => {
    confirmAbortRef.current?.abort();
    confirmAbortRef.current = null;
  };

  const ensureState = (): TaskFollowState => {
    if (stateRef.current === null) stateRef.current = initialTaskFollowState(settledSeq);
    return stateRef.current;
  };

  // 未処理の選択がある間だけチャット情報を読む（判定済みなら 0 を渡して無駄な再描画を避ける）
  const watchChatId =
    enabled && visible && open > 0 && selection !== null && selection.projectId === projectId && selection.seq > settledSeq
      ? selection.chatId
      : 0;
  const chat = useKnownChat(watchChatId, { fetch: watchChatId > 0 });

  const cancelFollow = useEffectEvent(() => {
    abortConfirm();
    const next = cancelPendingFollow(ensureState(), currentChatSelection()?.seq ?? 0);
    stateRef.current = next;
    setSettledSeq(next.settledSeq);
  });

  // プロジェクトが変わったら前のプロジェクトの保留・確認をリセットする
  const prevProjectRef = useRef(projectId);
  useEffect(() => {
    if (prevProjectRef.current === projectId) return;
    prevProjectRef.current = projectId;
    abortConfirm();
    const next = initialTaskFollowState(currentChatSelection()?.seq ?? 0);
    stateRef.current = next;
    setSettledSeq(next.settledSeq);
  }, [projectId]);

  // 表示中のタスク番号・表示状態が外から変わったときも、進行中の確認を閉じる
  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (prevOpenRef.current !== open) {
      prevOpenRef.current = open;
      abortConfirm();
    }
    if (!visible) abortConfirm();
  }, [open, visible]);

  // アンマウント時に進行中の確認を確実に閉じる
  useEffect(() => () => abortConfirm(), []);

  const runIntent = useEffectEvent((intent: TaskFollowIntent) => {
    abortConfirm();
    const controller = new AbortController();
    confirmAbortRef.current = controller;
    const isValid = () =>
      !controller.signal.aborted &&
      isFollowIntentValid(intent, {
        selection: currentChatSelection(),
        visible: latest.current.visible,
        projectId: latest.current.projectId,
        open: latest.current.open,
        chat: knownChat(intent.chatId),
      });
    if (onIntent) {
      void Promise.resolve(onIntent(intent, controller.signal, isValid)).finally(() => {
        if (confirmAbortRef.current === controller) confirmAbortRef.current = null;
      });
      return;
    }
    if (isValid()) switchTo(intent.toTask);
    if (confirmAbortRef.current === controller) confirmAbortRef.current = null;
  });

  const evaluate = useEffectEvent(() => {
    const result = evaluateTaskFollow(ensureState(), { enabled, visible, projectId, open }, selection, chat);
    stateRef.current = result.state;
    if (result.state.settledSeq !== settledSeq) setSettledSeq(result.state.settledSeq);
    if (result.abortConfirm) abortConfirm();
    if (result.intent) runIntent(result.intent);
  });

  useEffect(() => {
    evaluate();
  }, [enabled, visible, projectId, open, selection, chat]);

  return { cancelFollow };
}
