import "./sidebarGroupHeads.css";
import { Folder, SquarePen } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { groupsApi } from "@/features/groups/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { FOLD_ROW } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { NewChatItem } from "@/features/chat/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { ChatBucket } from "@/features/chatList/ui";
import { FOLD_GROUP } from "./foldLooks";
import { huedHeadProps } from "./bucketColor";
import type { useGroupSections } from "./useGroupSections";
import type { HeadContext, HeadLook, HeadTable } from "./BucketTree";

type Bucket = ChatBucket<PlacedDraft>;
type Fold = Pick<HeadContext, "open" | "toggle">;

/** グループ別の見出しに要るもの（ほかの見出しと同じ数え方・閉じた見出しの数・右クリック・色。workspaceHeads から渡す） */
export interface GroupHeadsInput {
  projectId: number;
  sections: ReturnType<typeof useGroupSections>;
  /** まとまりの色（「まとまりを色付きで表示」でないときは null） */
  hueOf: (bucket: Bucket) => number | null;
  count: (bucket: Bucket) => number;
  closedCounts: (bucket: Bucket, fold: Fold) => ReactNode;
  /** 右クリックの「◯ 件を既読にする」 */
  seen: (bucket: Bucket) => ReactNode;
  headMenu: (bucket: Bucket, lead?: ReactNode) => (e: MouseEvent) => void;
  /** 見出しの下の一覧（No Chat Group の見出しを出さないときは、この見た目で一覧に並べる） */
  main: HeadLook;
}

/**
 * サイドバーの「グループ別」の見出し（自分で作ったグループ = 名前の変更・並べ替え・＋・… / No Chat Group = グループの間への並べ替え・＋）の見た目の表
 * （No Chat Group の見出しを出すかは行の表の view）
 */
export function groupHeads({ projectId, sections, hueOf, count, closedCounts, seen, headMenu, main }: GroupHeadsInput): Pick<HeadTable, "group" | "ungrouped"> {
  return {
    group: (bucket, fold) => {
      const group = bucket.group!;
      const s = sections.sectionProps(group);
      const hued = huedHeadProps(hueOf(bucket));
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
                void groupsApi.renameGroup(group.id, name).catch(reportFailure("チャットのグループの名前を変更できませんでした"));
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
        wrapProps: s.dropProps as ComponentProps<"div">,
        childrenClass: "custom-group-grouped",
      };
    },
    ungrouped: (bucket, fold) => {
      if (fold.view.main) return main;
      const hued = huedHeadProps(hueOf(bucket));
      return {
        // グループと同じく、見出しのドラッグでグループの間へ並べ替える（チャットを落とすとグループから外す落とし先は、包む要素。見出しを出すかは行の表の view）
        head: {
          look: FOLD_ROW,
          className: hued.className,
          style: hued.style,
          draggable: true,
          title: "ドラッグでグループの間へ並べ替える",
          onContextMenu: headMenu(bucket, <NewChatItem key="new" place={{ projectId }} sameAs="" />),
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
        },
        wrap: sections.ungrouped.className,
        wrapProps: sections.ungrouped.dropProps as ComponentProps<"div">,
      };
    },
  };
}
