import { useEffect, useRef, useState } from "react";
import type { WorktreePrNotice } from "@shared/git/types";
import { prNoticeKey } from "@shared/worktrees/prNotice";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { useCell } from "@/foundation/ui/store";
import { PrNoticeDialog } from "./PrNoticeDialog";
import { nextAutoNotice, requestedNotice } from "./prNoticeHostModel";
import { prNoticeRequest, useWorktreePrNotices, worktreePrsStore } from "@/features/worktrees/ui";
import { worktreesApi } from "@/features/worktrees/ui";

/** GitHub に聞き直してもらう（コアが 30 秒以内の続けての頼みはまとめる。聞けなくても前の知らせのまま） */
const refreshNotices = () =>
  void worktreesApi
    .refreshWorktreePrs()
    .then((list) => worktreePrsStore.set(list))
    .catch(() => undefined);

/**
 * 片付けのダイアログ（どのウィンドウにも置く）。印・「片付ける」から開き直す頼み（openPrNotice。ウィンドウの中だけの値）を受け、
 * 頼んだウィンドウの中に開く（ほかのウィンドウで同じ知らせのダイアログが開いていても、そちらは閉じない）。
 * auto ならさらに、まだ確認を閉じていない知らせを 1 つずつひとりでに開く（メインウィンドウだけ。別ウィンドウでも開くと、ウィンドウの数だけ同じダイアログが開くため）。
 * 閉じると DB に覚え、どのウィンドウでもひとりでには出し直さない
 */
function PrNoticeDialogs({ auto }: { auto: boolean }) {
  const notices = useWorktreePrNotices();
  // 開いている確認の知らせ（片付けて一覧から消えても、閉じるまでは開いたときのものを出す）
  const [opened, setOpened] = useState<WorktreePrNotice | null>(null);
  // このウィンドウで一度開いた知らせ（閉じたあと、DB に覚えるのが届く前に開き直さない）
  const shown = useRef(new Set<string>());
  const requested = useCell(prNoticeRequest);
  useEffect(() => {
    if (!auto) return;
    const next = nextAutoNotice(notices, shown.current, opened !== null);
    if (!next) return;
    shown.current.add(prNoticeKey(next));
    setOpened(next);
  }, [auto, notices, opened]);
  // 印から開き直す
  useEffect(() => {
    if (requested === null) return;
    prNoticeRequest.set(null);
    const notice = requestedNotice(notices, requested);
    if (!notice) return;
    shown.current.add(requested);
    setOpened(notice);
  }, [requested, notices]);
  if (!opened) return null;
  const current = notices.find((n) => prNoticeKey(n) === prNoticeKey(opened));
  // ほかのウィンドウ・スマホで片付け始めたら、片付いたのと同じく閉じる（重ねて片付けると 409。閉じた覚えも残さない）
  return <PrNoticeDialog key={prNoticeKey(opened)} notice={current ?? opened} gone={!current || current.cleaning} onClose={() => setOpened(null)} />;
}

/** メインウィンドウ: 開いたとき・ウィンドウに戻ったときに GitHub に聞き直してもらい、まだ閉じていない知らせをひとりでに開く。印からも開く */
export function PrNoticeHost() {
  useEffect(refreshNotices, []);
  useWindowEvent("focus", refreshNotices);
  return <PrNoticeDialogs auto />;
}

/** 別ウィンドウ: 印・「片付ける」から頼まれたときだけ、このウィンドウに開く */
export function PrNoticeRequestHost() {
  return <PrNoticeDialogs auto={false} />;
}
