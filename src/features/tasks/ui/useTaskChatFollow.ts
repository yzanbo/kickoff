// ツールパネル（本体・ツールパネル別ウィンドウ）のタスク詳細を、チャットの表示選択に合わせて切り替える hook
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { currentChatSelection, knownChat, useChatSelection, useKnownChat } from "@/features/chat/ui";
import {
  cancelPendingFollow,
  evaluateTaskFollow,
  initialTaskFollowState,
  isFollowIntentValid,
  resolveInitialSettledSeq,
  type PanelProjectHandoff,
  type TaskFollowIntent,
  type TaskFollowState,
} from "./taskFollowModel";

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

/** プロジェクト切り替えによる同一コミット内のアンマウント→再マウント間で引き継ぐ一時ボックス */
let panelHandoff: { token: number; data: PanelProjectHandoff } | null = null;
let handoffToken = 0;

/** 引き継ぎ先を記録し、同一コミット内に受け取り手がいなければ（他画面切替・閉じ）直後のマイクロタスクで消す */
function recordPanelHandoff(data: PanelProjectHandoff): void {
  const token = ++handoffToken;
  panelHandoff = { token, data };
  queueMicrotask(() => {
    if (panelHandoff?.token === token) panelHandoff = null;
  });
}

/** 記録された引き継ぎを取り出して空にする */
function takePanelHandoff(): PanelProjectHandoff | null {
  const data = panelHandoff?.data ?? null;
  panelHandoff = null;
  return data;
}

/**
 * チャットの表示選択を監視し、表示中の同一プロジェクトの別タスク詳細だけを切り替える。
 * 返す cancelFollow は、利用者の手動選択や明示的な開く依頼のときに呼び、古い読み込み結果や確認をキャンセルする
 */
export function useTaskChatFollow({ enabled, visible, projectId, open, switchTo, onIntent }: UseTaskChatFollowOptions): { cancelFollow: () => void } {
  const selection = useChatSelection();
  // マウント時（useEffect）に初期化するまで未定（null）とし、別プロジェクトからの引き継ぎ前に過去選択を読まない
  const [settledSeq, setSettledSeq] = useState<number | null>(null);
  const stateRef = useRef<TaskFollowState | null>(null);
  const confirmAbortRef = useRef<AbortController | null>(null);
  const latest = useLatest({ enabled, visible, projectId, open });

  const abortConfirm = () => {
    confirmAbortRef.current?.abort();
    confirmAbortRef.current = null;
  };

  const ensureState = (): TaskFollowState => {
    if (stateRef.current === null) stateRef.current = initialTaskFollowState(settledSeq ?? currentChatSelection()?.seq ?? 0);
    return stateRef.current;
  };

  // 未処理の選択がある間だけチャット情報を読む（初期化前や判定済みなら 0 を渡して無駄な再描画を避ける）
  const watchChatId =
    settledSeq !== null && enabled && visible && open > 0 && selection !== null && selection.projectId === projectId && selection.seq > settledSeq
      ? selection.chatId
      : 0;
  const chat = useKnownChat(watchChatId, { fetch: watchChatId > 0 });

  const cancelFollow = useEffectEvent(() => {
    abortConfirm();
    const next = cancelPendingFollow(ensureState(), currentChatSelection()?.seq ?? 0);
    stateRef.current = next;
    setSettledSeq(next.settledSeq);
  });

  const initFollow = useEffectEvent(() => {
    const handoff = takePanelHandoff();
    // StrictMode の仮想アンマウント後の再実行では、すでに確定した状態を維持する
    if (stateRef.current !== null) {
      setSettledSeq(stateRef.current.settledSeq);
      return;
    }
    const initialSeq = resolveInitialSettledSeq({
      handoff,
      projectId,
      currentSeq: currentChatSelection()?.seq ?? 0,
      enabled,
      visible,
    });
    stateRef.current = initialTaskFollowState(initialSeq);
    setSettledSeq(initialSeq);
  });

  const cleanupFollow = useEffectEvent(() => {
    abortConfirm();
    if (latest.current.enabled && latest.current.visible && stateRef.current !== null) {
      recordPanelHandoff({ fromProjectId: latest.current.projectId, settledSeq: stateRef.current.ownProjectSettledSeq });
    }
  });

  // マウント時の引き継ぎ初期化とアンマウント時の引き継ぎ記録（StrictMode の二重実行にも安全）
  useEffect(() => {
    initFollow();
    return () => {
      cleanupFollow();
    };
  }, []);

  // 同じ部品のまま projectId だけが変わった場合も、前プロジェクトの消費位置を引き継いで初期化する
  const prevProjectRef = useRef(projectId);
  useEffect(() => {
    if (prevProjectRef.current === projectId) return;
    const prevProjectId = prevProjectRef.current;
    prevProjectRef.current = projectId;
    abortConfirm();
    const prevOwnSeq = stateRef.current?.ownProjectSettledSeq;
    const handoff: PanelProjectHandoff | null =
      enabled && visible && prevOwnSeq !== undefined ? { fromProjectId: prevProjectId, settledSeq: prevOwnSeq } : null;
    const initialSeq = resolveInitialSettledSeq({
      handoff,
      projectId,
      currentSeq: currentChatSelection()?.seq ?? 0,
      enabled,
      visible,
    });
    stateRef.current = initialTaskFollowState(initialSeq);
    setSettledSeq(initialSeq);
  }, [projectId, enabled, visible]);

  // 表示中のタスク番号・表示状態が外から変わったときも、進行中の確認を閉じる
  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (prevOpenRef.current !== open) {
      prevOpenRef.current = open;
      abortConfirm();
    }
    if (!visible) abortConfirm();
  }, [open, visible]);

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
    if (settledSeq === null || stateRef.current === null) return;
    const result = evaluateTaskFollow(stateRef.current, { enabled, visible, projectId, open }, selection, chat);
    stateRef.current = result.state;
    if (result.state.settledSeq !== settledSeq) setSettledSeq(result.state.settledSeq);
    if (result.abortConfirm) abortConfirm();
    if (result.intent) runIntent(result.intent);
  });

  useEffect(() => {
    evaluate();
  }, [enabled, visible, projectId, open, selection, chat, settledSeq]);

  return { cancelFollow };
}
