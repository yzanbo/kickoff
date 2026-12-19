import "./sidebarHeads.css";
import { Archive, Folder, GitBranch, Inbox, Pin, SquarePen } from "lucide-react";
import type { HTMLAttributes, MouseEvent, ReactNode } from "react";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import type { Chat } from "@shared/chat/types";
import type { StateCounts } from "@shared/chat/stateCounts";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { groupsApi } from "@/features/groups/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { FOLD_ROW } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { WORKPLACE_KIND_LABELS } from "@/foundation/ui/workplace/workplace";
import { BulkSeenItem, NewChatItem } from "@/features/chat/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { bucketMembers, newChatPlaceOf, type ChatBucket, type ChatGrouping } from "@/features/chatList/ui";
import { AFTER_PINNED, FOLD_GROUP, FOLD_SECTION } from "./foldLooks";
import { huedHeadProps } from "./bucketColor";
import { HeadCounts } from "./HeadCounts";
import type { useGroupSections } from "./useGroupSections";
import { useBucketArchiveDrop, type useWorkspaceDrops } from "./useWorkspaceDrops";
import { taskHeads } from "./sidebarTaskHeads";
import type { HeadSpec, HeadTable } from "./BucketTree";

type Bucket = ChatBucket<PlacedDraft>;
type Drop = ReturnType<typeof useWorkspaceDrops>["archiveDrop"];
/** 落とし先の印（落とせないときは、落とせる見た目にせず赤くする。アーカイブ・戻す・まとまりのアーカイブ済みで同じ） */
const dropClass = (drop: Drop) => drop.over && (drop.blocked ? "drop-blocked" : "drop-target");

/** まとまりの見出しの印（状態 = 列の色の点 / 作業場所 = ブランチ。ワークツリーは色付き、フォルダなしは薄く） */
function BucketMark({ bucket }: { bucket: Bucket }) {
  if (bucket.column) return <span className="status-group-dot" data-state={COLUMN_LOOKS[bucket.column].tone} aria-hidden />;
  const kind = bucket.place?.kind;
  if (!kind) return null;
  return <GitBranch size={13} className={cx(kind === "worktree" && "status-group-worktree", kind === "missing" && "status-group-gone")} />;
}

/** まとまり（グループ・No Group・作業場所）のいちばん下の「アーカイブ済み」の落とし先（落とすとアーカイブ。中の行をまとまりへ落とすと戻す） */
function ArchiveDropFrame({ projectId, groupId, children }: { projectId: number; groupId: number | null | undefined; children: ReactNode }) {
  const drop = useBucketArchiveDrop(projectId, groupId);
  return (
    <div className={cx("archive-drop nested-archive", dropClass(drop))} {...drop.props}>
      {children}
    </div>
  );
}

/** 固定したチャットと下書きの小見出し（グループ・作業場所の中） */
const PINNED_LIST: HeadSpec = {
  head: null,
  wrap: null,
  bare: true,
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
  /** 見出しの下の一覧（グループの見出しを出していないときの一覧・まとめないときの all） */
  mainKey: string;
  showGroups: boolean;
  grouping: ChatGrouping;
  /** まとまりのキー → 下書きの数（見出しの数に足す） */
  draftCounts: ReadonlyMap<string, number>;
  /** 「No Group」の見出しを出すか */
  ungroupedHead: boolean;
  /** 見出しの下の一覧の中身の代わり（hidden = 「No Group」を閉じているか。undefined = いつもどおり / null = 何も描かない / start = 最初のチャットを始める） */
  mainEmpty: (hidden: boolean) => "start" | null | undefined;
  colors: { hueOf: (bucket: Pick<Bucket, "key" | "kind" | "group" | "hue">) => number | null; onContextMenu: (e: MouseEvent, items: readonly ReactNode[]) => void };
  sections: ReturnType<typeof useGroupSections>;
  drops: ReturnType<typeof useWorkspaceDrops>;
  /** まとまりのチャットと、その子チャット（孫も）の状態ごとの数（閉じた見出しに出す。familyCounts） */
  familyCountsOf: (chats: readonly Chat[]) => StateCounts;
  /** チャットをドラッグしているか（ドラッグの間だけ出す落とし先） */
  chatDragging: boolean;
}

/** 見出しの開閉（BucketTree が渡す HeadContext の一部） */
type Fold = { open: boolean; toggle: () => void };

/** サイドバーの 1 つのプロジェクトのまとまりの見出しの表（BucketTree に渡す） */
export function workspaceHeads(o: WorkspaceHeadsInput): HeadTable<PlacedDraft> {
  const { projectId, colors, sections, drops, draftCounts } = o;
  const count = (bucket: Bucket) => bucket.chats.length + (draftCounts.get(bucket.key) ?? 0);
  // 閉じた見出しだけに、中（子チャットも）の状態ごとの数を出す（開いていれば行の印で分かるので重ねない）。押すとそのまとまりを開く
  const closedCounts = (bucket: Bucket, { open, toggle }: Fold) => !open && <HeadCounts counts={o.familyCountsOf(bucket.chats)} onOpen={toggle} className="head-counts-closed" />;
  // そのまとまりに並ぶチャット（子・孫も）をまとめて既読にする項目（どの見出しの右クリックにも置く）
  const seen = (bucket: Bucket) => <BulkSeenItem key="seen" chats={bucketMembers(bucket)} />;
  // 見出しの右クリック: 上から「新しいチャット」（渡したときだけ）・「◯ 件を既読にする」・（まとめているとき）「まとまりを色付きで表示」
  const headMenu = (bucket: Bucket, lead?: ReactNode) => (e: MouseEvent) => colors.onContextMenu(e, [lead, seen(bucket)]);
  const content = (hidden: boolean) => {
    const empty = o.mainEmpty(hidden);
    return empty === "start" ? (
      <button className="chat-row ghost" onClick={() => openTarget({ kind: "newChat", projectId })}>
        <SquarePen size={13} /> 最初のチャットを始める
      </button>
    ) : (
      empty
    );
  };
  // グループの見出しを出していないときの一覧（グループ別ならグループなしのまとまり。アーカイブ済みを落とすと戻す）
  const main = (bucket: Bucket): HeadSpec => ({
    head: null,
    wrap: cx("restore-drop", dropClass(drops.restoreDrop)),
    wrapProps: drops.restoreDrop.props,
    open: true,
    indent: false,
    content: content(false),
    pinnedApart: bucket.kind === "ungrouped" ? AFTER_PINNED : undefined,
  });
  // 作業場所・状態のまとまり（いちばん外の階層だけ色。作業場所のいちばん外の見出しの右クリックは、いちばん上にその作業場所で始める「新しいチャット」）
  const section = (bucket: Bucket, fold: Fold, parent?: Bucket): HeadSpec => {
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
      pinnedApart: AFTER_PINNED,
      childrenClass: "custom-group-grouped",
    };
  };
  return {
    waiting: (bucket) => ({ head: { look: FOLD_ROW, icon: Inbox, label: "要対応", count: bucket.chats.length, onContextMenu: headMenu(bucket) } }),
    // まとめないときの一覧と、いちばん上の下書き
    all: (bucket) => (bucket.key === o.mainKey ? main(bucket) : { head: null, wrap: null, bare: true }),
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
    group: (bucket, fold) => {
      const group = bucket.group!;
      const s = sections.sectionProps(group);
      const hued = huedHeadProps(colors.hueOf(bucket));
      const pressLabel = fold.open ? "閉じる" : "開く";
      return {
        head: {
          look: FOLD_GROUP,
          className: hued.className,
          style: hued.style,
          draggable: !s.renaming,
          title: "ドラッグでグループを並べ替える（右クリックでメニュー・名前をダブルクリックで名前を変更）",
          onContextMenu: (e) => s.menu.openFor(group, e, seen(bucket)),
          onClick: (e) => {
            // 矢印以外のところを押しても開閉する（矢印・＋・…・名前の入力欄は除く）
            if ((e.target as HTMLElement).closest("button, input")) return;
            fold.toggle();
          },
          ...s.dragProps,
          icon: Folder,
          // 名前の編集中は、ほかの操作を隠す（押し直して編集が始まり直さないように）
          name: s.renaming ? (
            <InlineName
              initial={group.name}
              onSubmit={(name) => {
                s.onRenameEnd();
                void groupsApi.renameGroup(group.id, name);
              }}
              onCancel={s.onRenameEnd}
            />
          ) : (
            <button
              type="button"
              className="custom-group-name"
              title={`${pressLabel}（ダブルクリックで名前を変更）`}
              onClick={(e) => {
                // ダブルクリック（名前の変更）の 2 回目は数えない
                if (e.detail > 1) return;
                fold.toggle();
              }}
              onDoubleClick={s.onRenameStart}
            >
              {group.name}
            </button>
          ),
          count: s.renaming ? undefined : count(bucket),
          actions: !s.renaming && (
            <>
              {closedCounts(bucket, fold)}
              <IconButton
                icon={SquarePen}
                label={`${group.name} に新しいチャット`}
                title={`「${group.name}」に新しいチャット`}
                iconSize={13}
                className="custom-group-add"
                onClick={() => openTarget({ kind: "newChat", projectId, groupId: group.id })}
              />
              {s.menu.button(group, seen(bucket))}
            </>
          ),
        },
        wrap: cx("custom-group", s.dropClass),
        wrapProps: s.dropProps as HTMLAttributes<HTMLDivElement>,
        pinnedApart: AFTER_PINNED,
        childrenClass: "custom-group-grouped",
      };
    },
    ungrouped: (bucket, fold) => {
      if (!o.showGroups) return main(bucket);
      const hued = huedHeadProps(colors.hueOf(bucket));
      return {
        // グループと同じく、見出しのドラッグでグループの間へ並べ替える（チャットを落とすとグループから外す落とし先は、包む要素）
        head: o.ungroupedHead
          ? {
              look: FOLD_ROW,
              className: hued.className,
              style: hued.style,
              draggable: true,
              title: "ドラッグでグループの間へ並べ替える",
              onContextMenu: headMenu(bucket, <NewChatItem key="new" place={{ projectId }} sameAs="" onSelect={() => openTarget({ kind: "newChat", projectId })} />),
              ...sections.ungrouped.dragProps,
              label: NO_GROUP_LABEL,
              count: count(bucket),
              actions: (
                <>
                  {closedCounts(bucket, fold)}
                  <IconButton icon={SquarePen} label={`${NO_GROUP_LABEL} で新しいチャット`} iconSize={13} className="custom-group-add" onClick={() => openTarget({ kind: "newChat", projectId })} />
                  {/* グループの見出しと＋の位置をそろえるため、右端の「…」の分を空けておく */}
                  <span className="group-menu-spacer" aria-hidden />
                </>
              ),
            }
          : null,
        wrap: sections.ungrouped.className,
        wrapProps: sections.ungrouped.dropProps as HTMLAttributes<HTMLDivElement>,
        content: content(!fold.open),
        pinnedApart: AFTER_PINNED,
      };
    },
    worktree: (bucket, ctx) => section(bucket, ctx, ctx.parent),
    ...taskHeads({ projectId, count, closedCounts, headMenu, dragging: o.chatDragging }),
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
              <div className={cx("archive-drop", dropClass(drops.archiveDrop))} {...drops.archiveDrop.props}>
                {s}
              </div>
            ),
            childrenClass: "custom-group-grouped",
            rowsClass: "archived-rows",
          },
  };
}
