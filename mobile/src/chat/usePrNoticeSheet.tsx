// 片付けのボトムシートを開く・閉じる（一覧とチャットの画面で使う）。開いている間も知らせを本体の今のものから読み、片付いた・片付け中になったら閉じる
// （ほかの端末・Mac で片付け始めた）。開いたら、この端末で開いた覚えに足す（ひとりでには開き直さない）。
// auto: そのワークツリーのチャットの画面なら、その知らせ。この端末でまだ開いていなければ 1 回だけひとりでに開く（プッシュでは知らせない）。
// covered: 同じ画面でほかのシート（完了待ち）を出しているか、後ろの画面にいるか。その間はひとりでに開かず、終わってから開く
import { useEffect, useState } from "react";
import type { WorktreePrNotice } from "@shared/git/types";
import { nextOpenedNotice, openedNoticeOf, prNoticeSeenKey } from "../lib/prCleanup";
import type { HostState } from "../lib/hostState";
import type { HostSession } from "../state/hostSession";
import { usePrNoticesSeen } from "../state/prNoticeSeen";
import { PrCleanupSheet } from "./PrCleanupSheet";

export function usePrNoticeSheet(hostId: string, session: HostSession | null, state: HostState, auto: WorktreePrNotice | null = null, covered = false) {
  const [opened, setOpened] = useState<WorktreePrNotice | null>(null);
  const [seen, addSeen] = usePrNoticesSeen(hostId);
  const next = nextOpenedNotice(opened, { notices: state.prNotices, auto, seen, covered });
  if (next !== opened) setOpened(next);
  // 開いた覚えに足す（片付けに失敗して印が戻っても、ひとりでには開き直さない）
  useEffect(() => {
    if (opened) addSeen(prNoticeSeenKey(opened));
  }, [opened, addSeen]);
  const open = (notice: WorktreePrNotice) => {
    if (!notice.cleaning) setOpened(notice);
  };
  const current = openedNoticeOf(state.prNotices, opened);
  const sheet =
    current ? (
      <PrCleanupSheet session={session} notice={current} projectName={state.projects.find((p) => p.id === current.project_id)?.name ?? "プロジェクト"} chats={state.chats} onClose={() => setOpened(null)} />
    ) : null;
  return { open, sheet };
}
