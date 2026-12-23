import "./sidebarHeads.css";
import { Archive, GitBranch, Inbox, Pin, SquarePen } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import type { Chat } from "@shared/chat/types";
import type { StateCounts } from "@shared/chat/stateCounts";
import { cx } from "@/foundation/ui/lib/cx";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { FOLD_ROW } from "@/foundation/ui/kit/FoldHead";
import { WORKPLACE_KIND_LABELS } from "@/foundation/ui/workplace/workplace";
import { BulkSeenItem, NewChatItem } from "@/features/chat/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { bucketMembers, newChatPlaceOf, targetMarkClass, type ChatBucket } from "@/features/chatList/ui";
import { FOLD_SECTION } from "./foldLooks";
import { huedHeadProps } from "./bucketColor";
import { HeadCounts } from "./HeadCounts";
import type { useGroupSections } from "./useGroupSections";
import { useBucketArchiveDrop, type useWorkspaceDrops } from "./useWorkspaceDrops";
import { taskHeads } from "./sidebarTaskHeads";
import { groupHeads } from "./sidebarGroupHeads";
import type { HeadContext, HeadLook, HeadTable } from "./BucketTree";

type Bucket = ChatBucket<PlacedDraft>;
type Drop = ReturnType<typeof useWorkspaceDrops>["archiveFoot"];
/** 落とし先の印（落とせないときは、落とせる見た目にせず赤くする。アーカイブ・戻す・まとまりのアーカイブ済みで同じ） */
const dropClass = (drop: Drop) => targetMarkClass(drop.mark);

/** まとまりの見出しの印（状態 = 列の色の点 / 作業場所 = ブランチ。ワークツリーは色付き、フォルダなしは薄く） */
function BucketMark({ bucket }: { bucket: Bucket }) {
  if (bucket.column) return <span className="status-group-dot" data-state={COLUMN_LOOKS[bucket.column].tone} aria-hidden />;
  const kind = bucket.place?.kind;
  if (!kind) return null;
  return <GitBranch size={13} className={cx(kind === "worktree" && "status-group-worktree", kind === "missing" && "status-group-gone")} />;
}

/** まとまり（グループ・No Chat Group・作業場所）のいちばん下の「アーカイブ済み」の落とし先（落とすとアーカイブ。中の行をまとまりへ落とすと戻す） */
function ArchiveDropFrame({ projectId, groupId, children }: { projectId: number; groupId: number | null | undefined; children: ReactNode }) {
  const drop = useBucketArchiveDrop(projectId, groupId);
  return (
    <div className={cx("archive-drop nested-archive", dropClass(drop))} {...drop.props}>
      {children}
    </div>
  );
}

/** 固定したチャットと下書きの小見出し（グループ・作業場所の中。行の表で固定を分けたまとまり） */
const PINNED_LIST: HeadLook = {
  wrap: null,
  frame: (section) => (
    <section className="sidebar-pinned-list" aria-label="固定したチャット">
      <div className="sidebar-pinned-head">
        <Pin size={12} aria-hidden />
        <span>固定</span>
      </div>
      {section}
    </section>
  ),
};

export interface WorkspaceHeadsInput {
  projectId: number;
  /** まとまりのキー → 下書きの数（見出しの数に足す） */
  draftCounts: ReadonlyMap<string, number>;
  colors: { hueOf: (bucket: Pick<Bucket, "key" | "kind" | "group" | "hue">) => number | null; onContextMenu: (e: MouseEvent, items: readonly ReactNode[]) => void };
  sections: ReturnType<typeof useGroupSections>;
  drops: ReturnType<typeof useWorkspaceDrops>;
  /** まとまりのチャットと、その子チャット（孫も）の状態ごとの数（閉じた見出しに出す。familyCounts） */
  familyCountsOf: (chats: readonly Chat[]) => StateCounts;
}

/** 見出しの開閉（BucketTree が渡す HeadContext の一部） */
type Fold = Pick<HeadContext, "open" | "toggle">;

/** 見出しの下の一覧が空のときの案内「最初のチャットを始める」（BucketTree の startGuide） */
export function StartChatGuide({ projectId }: { projectId: number }) {
  return (
    <button className="chat-row ghost" onClick={() => openTarget({ kind: "newChat", projectId })}>
      <SquarePen size={13} /> 最初のチャットを始める
    </button>
  );
}

/** サイドバーの 1 つのプロジェクトのまとまりの見出しの見た目の表（BucketTree に渡す。出すか・開閉・固定を分けるか・案内は行の表の view） */
export function workspaceHeads(o: WorkspaceHeadsInput): HeadTable {
  const { projectId, colors, sections, drops, draftCounts } = o;
  const count = (bucket: Bucket) => bucket.chats.length + (draftCounts.get(bucket.key) ?? 0);
  // 閉じた見出しだけに、中（子チャットも）の状態ごとの数を出す（開いていれば行の印で分かるので重ねない）。押すとそのまとまりを開く
  const closedCounts = (bucket: Bucket, { open, toggle }: Fold) => !open && <HeadCounts counts={o.familyCountsOf(bucket.chats)} onOpen={toggle} className="head-counts-closed" />;
  // そのまとまりに並ぶチャット（子・孫も）をまとめて既読にする項目（どの見出しの右クリックにも置く）
  const seen = (bucket: Bucket) => <BulkSeenItem key="seen" chats={bucketMembers(bucket)} />;
  // 見出しの右クリック: 上から「新しいチャット」（渡したときだけ）・「◯ 件を既読にする」・（まとめているとき）「まとまりを色付きで表示」
  const headMenu = (bucket: Bucket, lead?: ReactNode) => (e: MouseEvent) => colors.onContextMenu(e, [lead, seen(bucket)]);
  // 見出しの下の一覧（グループの見出しを出していないときの一覧・まとめないときの all。アーカイブ済みを落とすと戻す）
  const main: HeadLook = { wrap: cx("restore-drop", dropClass(drops.restoreDrop)), wrapProps: drops.restoreDrop.props, indent: false };
  // 作業場所・状態のまとまり（いちばん外の階層だけ色。作業場所のいちばん外の見出しの右クリックは、いちばん上にその作業場所で始める「新しいチャット」）
  const section = (bucket: Bucket, fold: Fold, parent?: Bucket): HeadLook => {
    const outer = !parent || parent.kind === "all";
    const place = outer ? newChatPlaceOf(bucket) : null;
    return {
      head: {
        look: FOLD_SECTION,
        title: bucket.title,
        label: (
          <>
            <BucketMark bucket={bucket} />
            <span className="status-group-label">{bucket.label}</span>
            {bucket.place && <span className="status-group-extra">{WORKPLACE_KIND_LABELS[bucket.place.kind]}</span>}
          </>
        ),
        count: count(bucket),
        actions: closedCounts(bucket, fold),
        ...huedHeadProps(outer ? colors.hueOf(bucket) : null),
        onContextMenu: headMenu(
          bucket,
          place && <NewChatItem key="new" place={place} branch={bucket.place?.name ?? null} sameAs="" onSelect={() => openTarget({ kind: "newChat", projectId: place.projectId, groupId: place.group, worktree: place.worktree })} />,
        ),
      },
      childrenClass: "custom-group-grouped",
    };
  };
  return {
    waiting: (bucket) => ({ head: { look: FOLD_ROW, icon: Inbox, label: "要対応", count: bucket.chats.length, onContextMenu: headMenu(bucket) } }),
    // まとめないときの一覧と、いちばん上の下書き
    all: (_bucket, { view }) => (view.main ? main : { wrap: null }),
    pinned: (bucket, ctx) =>
      ctx.parent
        ? PINNED_LIST
        : {
            head: {
              look: FOLD_ROW,
              icon: Pin,
              label: "固定",
              count: bucket.chats.length + bucket.drafts.length,
              actions: closedCounts(bucket, ctx),
              ...huedHeadProps(colors.hueOf(bucket)),
              onContextMenu: headMenu(bucket),
            },
            wrap: cx(FOLD_ROW.wrap, "pinned"),
          },
    ...groupHeads({ projectId, sections, hueOf: colors.hueOf, count, closedCounts, seen, headMenu, main }),
    worktree: (bucket, ctx) => section(bucket, ctx, ctx.parent),
    ...taskHeads({ projectId, count, closedCounts, headMenu }),
    status: (bucket, ctx) => section(bucket, ctx, ctx.parent),
    archived: (bucket, { parent }) =>
      parent
        ? {
            head: { look: FOLD_ROW, icon: Archive, label: "アーカイブ済み", count: bucket.chats.length, title: "ここへチャットをドラッグすると、確かめてからアーカイブします", onContextMenu: headMenu(bucket) },
            frame: (s) => (
              <ArchiveDropFrame projectId={projectId} groupId={parent.kind === "group" ? parent.group?.id : parent.kind === "ungrouped" ? null : undefined}>
                {s}
              </ArchiveDropFrame>
            ),
            rowsClass: "archived-rows",
          }
        : {
            // チャットの行をここへドラッグすると、確かめてからアーカイブする（中も、ほかのチャットと同じまとめ方で出す。グループには分けない）
            head: { look: FOLD_ROW, icon: Archive, label: "アーカイブ済み", count: bucket.chats.length, ...huedHeadProps(colors.hueOf(bucket)), onContextMenu: headMenu(bucket) },
            frame: (s) => (
              <div className={cx("archive-drop", dropClass(drops.archiveFoot))} {...drops.archiveFoot.props}>
                {s}
              </div>
            ),
            childrenClass: "custom-group-grouped",
            rowsClass: "archived-rows",
          },
  };
}
