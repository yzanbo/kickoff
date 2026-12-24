// 片付けのボトムシートを開く・閉じる（一覧とチャットの画面で使う）。開いている間も知らせを本体の今のものから読み、片付いた・片付け中になったら閉じる
// （ほかの端末・Mac で片付け始めた）。開いたら、この端末で開いた覚えに足す（ひとりでには開き直さない）。
// auto: そのワークツリーのチャットの画面なら、その知らせ。この端末でまだ開いていなければ 1 回だけひとりでに開く（プッシュでは知らせない）。
// covered: 同じ画面でほかのシート（完了待ち）を出しているか、後ろの画面にいるか。その間はひとりでに開かず、終わってから開く
import { useEffect, useState } from "react";
import type { WorktreePrNotice } from "@shared/git/types";
import { prNoticeKey } from "@shared/worktrees/prNotice";
import { prNoticeSeenKey, shouldAutoOpen } from "../lib/prCleanup";
import type { HostState } from "../lib/hostState";
import type { HostSession } from "../state/hostSession";
import { usePrNoticesSeen } from "../state/prNoticeSeen";
import { PrCleanupSheet } from "./PrCleanupSheet";

export function usePrNoticeSheet(hostId: string, session: HostSession | null, state: HostState, auto: WorktreePrNotice | null = null, covered = false) {
  const [opened, setOpened] = useState<WorktreePrNotice | null>(null);
  const [seen, addSeen] = usePrNoticesSeen(hostId);
  const current = opened && state.prNotices.find((n) => prNoticeKey(n) === prNoticeKey(opened));
  // 片付いた・片付け中になったら閉じる（片付けに失敗して印が戻っても、ひとりでには開き直さない）
  const gone = opened !== null && (!current || current.cleaning);
  useEffect(() => {
    if (gone) setOpened(null);
  }, [gone]);
  const open = (notice: WorktreePrNotice) => {
    if (notice.cleaning) return;
    addSeen(prNoticeSeenKey(notice));
    setOpened(notice);
  };
  // 開いた覚えを読み終えてから決める（読む前に開くと、前に「あとで」としたものまで開き直す）
  const autoOpen = seen !== null && opened === null && shouldAutoOpen(auto, seen, covered) ? auto : null;
  useEffect(() => {
    if (!autoOpen) return;
    addSeen(prNoticeSeenKey(autoOpen));
    setOpened(autoOpen);
  }, [autoOpen, addSeen]);
  const sheet =
    current && !current.cleaning ? (
      <PrCleanupSheet session={session} notice={current} projectName={state.projects.find((p) => p.id === current.project_id)?.name ?? "プロジェクト"} chats={state.chats} onClose={() => setOpened(null)} />
    ) : null;
  return { open, sheet };
}
