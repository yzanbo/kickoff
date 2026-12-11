import "./PrNoticeMark.css";
import { GitMerge, GitPullRequestClosed } from "lucide-react";
import type { KeyboardEvent, MouseEvent } from "react";
import type { WorktreePrNotice } from "@shared/git/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import { openPrNotice, useWorktreePrLookup } from "@/features/worktrees/ui";
import { githubKeys } from "@/features/github/ui/keys";
import { prNoticeMarkLabel, prNoticeTitle } from "@shared/github/prNotice";

/**
 * ワークツリーの PR がマージされた・閉じられた印（「マージ済み」「閉じた」。片付けるまで出す）。押すと片付けの確認を開く。
 * チャットの行・カードの中にも置くので、押してもその行を開かない（ボタンの中に置けるよう span の role="button"）
 */
export function PrNoticeMark({ notice, iconOnly = false }: { notice: WorktreePrNotice; iconOnly?: boolean }) {
  const Icon = notice.pr.state === "MERGED" ? GitMerge : GitPullRequestClosed;
  const open = (e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation();
    e.preventDefault();
    openPrNotice(notice);
  };
  return (
    <span
      role="button"
      tabIndex={0}
      data-look="outline"
      className={cx("pr-notice-mark tag", iconOnly && "icon-only")}
      data-pr-state={notice.pr.state === "MERGED" ? "merged" : "closed"}
      aria-label={`${prNoticeTitle(notice)}（押すと片付けの確認を開きます）`}
      {...tipProps(`${prNoticeTitle(notice)}（押すと、ワークツリーとチャットを片付ける確認を開きます）`)}
      onClick={open}
      onMouseDown={(e) => e.stopPropagation()}
      // 押すのと同じキー（githubKeys.openPrNotice。既定 Enter・Space）
      onKeyDown={(e) => matchKeyOf(e, githubKeys.openPrNotice) && open(e)}
    >
      <Icon size={11} aria-hidden />
      {!iconOnly && <span>{prNoticeMarkLabel(notice)}</span>}
    </span>
  );
}

/** 作業場所（ワークツリーのフォルダ）に知らせがあれば印を出す */
export function WorktreePrMark({ worktree, iconOnly }: { worktree: string | null | undefined; iconOnly?: boolean }) {
  const notice = useWorktreePrLookup()(worktree);
  return notice ? <PrNoticeMark notice={notice} iconOnly={iconOnly} /> : null;
}
