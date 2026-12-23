import { ArchiveRestore, ChevronDown, ChevronRight, Pin, SquarePen } from "lucide-react";
import type { DragEvent } from "react";
import type { ChatGroup } from "@shared/groups/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { cx } from "@/foundation/ui/lib/cx";
import { open } from "@/foundation/ui/navigation/open";
import { href, navigate } from "@/foundation/ui/navigation/router";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { HeadCounts } from "./HeadCounts";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { pressedLeftOfName } from "@/foundation/ui/kit/layout/FoldToggle";
import { changeProject, confirmRestoreProject, ProjectGroupChip, ProjectMark, useProjectMenu } from "@/features/projects/ui";
import { GroupPickMenu } from "@/features/groups/ui";
import { ProjectBulkSeenItem } from "@/features/chat/ui";
import type { CountedColumn, StateCounts } from "@shared/chat/stateCounts";

/**
 * サイドバーのプロジェクトの見出し（どのプロジェクトを見ているかが一目でわかるよう、プロジェクトの色のカードにする）。
 * 左の矢印（名前より左のどこでも）を押すと、選ばずに開閉だけする。カードのほかの部分（中のボタンを除く）を押すと、選んでいて開いていれば閉じ、それ以外は選び直して開く（サイドバー全体で同じ）。
 * 出すのは、いつも使うものだけ: チャット一覧の開閉（矢印）・名前（押すとカンバン）・固定（固定しているかは色と塗りで分かる）・状態ごとのチャット数・
 * 新しいチャット（＋）。
 * 名前の下の 2 行目に、チャット数と、スライドのときだけグループの名前を出す（縦並びでは見出しで分かる）。
 * マウスを乗せたときだけ出す操作は作らない。ほかの操作（固定する・グループを作成など）は右クリックのメニュー、
 * すべてのプロジェクトに効く設定（チャットの並べ方など）は一覧の上の見出しの行に置く。
 * しまった（アーカイブした）プロジェクトは、ピンの代わりに戻すボタンを出す。共通は固定・並べ替え・アーカイブの外なので、ピンを出さない。
 * 右クリックで、プロジェクトに対するすべての操作をまとまりに分けたメニュー（useProjectMenu）
 */
export function WorkspaceHead({
  project,
  groups,
  active,
  collapsed,
  onToggleCollapsed,
  chatCount,
  counts,
  stateFilter,
  onStateFilter,
  onCreateGroup,
  headDrag,
  groupShown,
}: {
  project: Project;
  groups: ChatGroup[];
  active: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  chatCount: number;
  /** 作業中・回答待ち・未読・失敗のチャット数 */
  counts: StateCounts;
  /** 状態の数を押して絞っている状態 */
  stateFilter: CountedColumn | null;
  onStateFilter: (state: CountedColumn | null) => void;
  onCreateGroup: () => void;
  /** 縦並びのとき: 見出しのカードをつかんでプロジェクトを並べ替える */
  headDrag?: { onDragStart: (e: DragEvent) => void; onDragEnd: () => void };
  /** スライドのとき: グループの名前を出す */
  groupShown?: boolean;
}) {
  // ＋を押したときの、作成先のグループを選ぶメニュー
  const pickMenu = useContextMenu();
  const projectMenu = useProjectMenu([project]);
  // 名前の前のアイコン（すべての見出しで 1 つの設定。右クリックの「アイコンを表示」）
  const [headIcon, setHeadIcon] = useSetting(storage.settings.headIcon);
  /**
   * カードの矢印以外を押したとき（サイドバー全体で同じ）: 選んでいて開いていれば閉じる。
   * それ以外（選んでいない・選んでいて閉じている）は、選び直して開く（カンバンを開き、チャット一覧も開く）
   */
  const press = () => {
    if (active && !collapsed) return onToggleCollapsed();
    navigate({ name: "project", id: project.id, tab: "board" });
    if (collapsed) onToggleCollapsed();
  };
  const pressLabel = active && !collapsed ? "チャット一覧を閉じる" : `${project.name} のカンバンを開く`;
  const common = isCommonProject(project);
  const menuHint = common ? "右クリックでメニュー" : "右クリックで固定・アーカイブ";
  return (
    <>
      <div
        className={cx("workspace-head", active && "active", project.archived_at && "archived")}
        draggable={Boolean(headDrag)}
        data-drop-row=""
        title={headDrag ? `ドラッグでプロジェクトを並べ替える（${menuHint}）` : menuHint}
        onContextMenu={(e) =>
          projectMenu.open(e, project, {
            onCreateGroup,
            collapse: { collapsed, toggle: onToggleCollapsed },
            icon: { shown: headIcon, toggle: () => setHeadIcon(!headIcon) },
            read: <ProjectBulkSeenItem projectId={project.id} />,
          })
        }
        onClick={(e) => {
          // カードの矢印以外のところを押すと、選んで開く / 開閉する。中のボタン（矢印・ピン・状態の数・＋）はそちらの動き
          if ((e.target as HTMLElement).closest("button, a, input, select")) return;
          // 名前より左（矢印のまわりの余白）は、矢印を押したのと同じく開閉だけ
          if (pressedLeftOfName(e, e.currentTarget.querySelector(".workspace-title"))) return onToggleCollapsed();
          press();
        }}
        {...headDrag}
      >
        {/* 開閉の矢印（ほかの開閉の矢印と同じ灰色。押すと、選んでいてもいなくても開閉だけする） */}
        <IconButton
          icon={collapsed ? ChevronRight : ChevronDown}
          iconSize={15}
          className="workspace-toggle"
          aria-expanded={!collapsed}
          label={collapsed ? `${project.name} のチャット一覧を開く` : `${project.name} のチャット一覧を閉じる`}
          title={collapsed ? "チャット一覧を開く" : "チャット一覧を閉じる"}
          onClick={onToggleCollapsed}
        />
        <a
          className="workspace-title"
          href={href({ name: "project", id: project.id, tab: "board" })}
          title={pressLabel}
          onClick={(e) => {
            // 名前を押しても、カードを押したのと同じ
            e.preventDefault();
            press();
          }}
        >
          {/* プロジェクトの色は、この印だけに出す（画面の見出しの名前・バッジと同じ）。隠すのは右クリックの「アイコンを表示」を外したときだけ（名前が切れても隠さない） */}
          {headIcon && <ProjectMark project={project} size="md" />}
          <span className="workspace-title-text">
            <span className="workspace-name">{project.name}</span>
            {/* 2 行目: グループの名前とチャット数（カードを 1 行で表示のときは、行ごと出さない）。狭いときに切れるのがチャット数になるよう、名前を先に置く */}
            <span className="workspace-sub">
              {groupShown && <ProjectGroupChip project={project} />}
              {chatCount} チャット
            </span>
          </span>
        </a>
        {common ? null : project.archived_at ? (
          <IconButton icon={ArchiveRestore} label={`${project.name} をアーカイブから戻す`} title="アーカイブから戻す" onClick={() => void confirmRestoreProject(project)} />
        ) : (
          // いつも出し、固定しているか見た目で分かるようにする（固定: プロジェクトの色で塗る / していない: 薄い灰の線）
          <IconButton
            icon={Pin}
            iconSize={13}
            className={cx("workspace-pin", project.pinned && "pinned")}
            iconClassName={project.pinned ? "pin-filled" : undefined}
            label={project.pinned ? `${project.name} の固定をやめる` : `${project.name} を上に固定`}
            title={project.pinned ? "上に固定しています（押すと固定をやめる）" : "上に固定"}
            aria-pressed={project.pinned}
            onClick={() => changeProject(project.id, { pinned: !project.pinned })}
          />
        )}
        <HeadCounts counts={counts} filter={stateFilter} onFilter={onStateFilter} />
        <IconButton
          icon={SquarePen}
          label={`${project.name} の新しいチャット`}
          title={groups.length > 0 ? "新しいチャット（作成先のグループを選ぶ）" : "新しいチャット"}
          // 新しいチャットのキーは見ているプロジェクトで、グループを選ばずに始めるので、見ているプロジェクトの＋で、グループを選ばないときだけ添える
          command={groups.length > 0 || !active ? null : "chat.new"}
          iconSize={15}
          className="workspace-new-chat"
          aria-haspopup={groups.length > 0 ? "menu" : undefined}
          aria-expanded={groups.length > 0 ? pickMenu.isOpen : undefined}
          onClick={(e) => {
            // グループがあれば、どこに作るかを選んでもらう（開いているときに押したら閉じる）
            if (groups.length === 0) return open({ kind: "newChat", projectId: project.id });
            pickMenu.toggle(e);
          }}
        />
      </div>
      {pickMenu.menu && (
        <GroupPickMenu
          at={pickMenu.menu.at}
          groups={groups}
          ignore=".workspace-new-chat"
          onPick={(group) => open({ kind: "newChat", projectId: project.id, groupId: group })}
          onClose={pickMenu.close}
        />
      )}
      {projectMenu.element}
    </>
  );
}
