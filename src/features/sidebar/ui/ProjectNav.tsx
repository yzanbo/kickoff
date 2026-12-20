import "./ProjectNav.css";
import { Archive, Plus } from "lucide-react";
import { cx } from "@/foundation/ui/lib/cx";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { isCommonProject } from "@shared/projects/kinds";
import { NO_CHATS } from "@/features/chat/ui";
import { NO_GROUPS } from "@/features/groups/ui";
import { SelectionBar } from "@/features/chatList/ui";
import { FOLD_ROW, FoldHead } from "@/foundation/ui/kit/FoldHead";
import { ProjectList } from "./ProjectList";
import { useProjectNav } from "./useProjectNav";
import { WaitingInbox } from "./WaitingInbox";
import { WorkspacePage } from "./WorkspacePage";
import { ProjectListHead } from "./ProjectListHead";
import { tagLabel } from "@/features/projects/ui";
import { useSidebarSelection } from "./sidebarSelection";

interface Props {
  /** プロジェクトごとのチャット（アーカイブ済みは一覧の下に出すときだけ含む）とグループ（どちらも店 stores/ から） */
  chats: Record<number, Chat[]>;
  /** ⌘ / Shift で選べるチャット（chats に子チャット（孫も）を足したもの。まとめて操作する欄が選んだものを引く） */
  selectable: Record<number, Chat[]>;
  groups: Record<number, ChatGroup[]>;
  onNewProject: () => void;
}

/**
 * プロジェクトごとのサイドバー。
 * 1 ページ = 1 プロジェクトのチャット一覧で、横スワイプ・下部のアイコン・ショートカットで切り替えるか、
 * 縦に並べる（ProjectList）。状態と操作は useProjectNav、描き分ける形（共通だけ・要対応だけ × 状態順・プロジェクトの一覧）は navLayoutModel。
 * タグで絞り込んで合うプロジェクトがないとき・要対応がないときは、その旨と戻すボタンを出す（waitingEmpty）
 */
export function ProjectNav({ chats, selectable, groups, onNewProject }: Props) {
  const nav = useProjectNav(chats);
  const { shape, archived, visible, setWaitingOnly, tagFilter, showArchived, setShowArchived } = nav;
  // 複数選んだチャットをまとめて操作する欄（選んでいるときだけ、下の行の上に出す）。hooks は、下の早い return より前に呼ぶ
  const selection = useSidebarSelection();

  // 共通だけのときも「プロジェクトがまだありません」の案内を出す。共通の枠はその上に置く（並べ方によらず、すぐ共通で相談を始められるように。
  // 開閉は覚えたまま: 要対応の出し方によらず開いて見せない）
  if (shape.kind === "commonOnly") {
    const common = visible.find(isCommonProject);
    return (
      <div className={cx("workspaces", nav.compact && "compact")}>
        <div className="workspace-stack">
          {common && (
            <WorkspacePage
              project={common}
              chats={chats[common.id] ?? NO_CHATS}
              groups={groups[common.id] ?? NO_GROUPS}
              hidden={false}
              collapsed={nav.collapsedMap.get(common.id)}
              onCollapsedChange={nav.collapsedMap.set}
            />
          )}
          <div className="workspace-empty">
            <p className="empty-note workspace-empty-text">プロジェクトがまだありません。作ると、ここにプロジェクトとチャットが並び、答えを待っているものは「要対応」に集まります。</p>
            <button className="sidebar-new" onClick={onNewProject}>
              <Plus size={14} /> 新しいプロジェクト
            </button>
          </div>
        </div>
        {selection && <SelectionBar selection={selection} chats={selectable} groups={groups} />}
      </div>
    );
  }

  /** タグで絞り込んで、合うプロジェクトがひとつもないときの知らせ（要対応より先に知らせる。出すかは shape が決める） */
  const tagEmptyNotice = (
    <div className="waiting-empty">
      <p className="empty-note chat-search-empty">タグ「{tagFilter.selected.map(tagLabel).join("、")}」に合うプロジェクトはありません</p>
      <button className="chat-row ghost" onClick={tagFilter.clear}>
        絞り込みを外す
      </button>
    </div>
  );

  const selectionBar = selection && <SelectionBar selection={selection} chats={selectable} groups={groups} />;

  // 要対応だけ × 状態順: プロジェクトの一覧の代わりに、待っているチャットだけをプロジェクトをまたいで状態順に並べる
  if (shape.kind === "inbox") {
    return (
      <div className={cx("workspaces", nav.compact && "compact")}>
        <ProjectListHead nav={nav} />
        <div className="workspace-stack">{shape.tagEmpty ? tagEmptyNotice : <WaitingInbox variant="list" order="status" />}</div>
        {selectionBar}
      </div>
    );
  }

  /**
   * 縦並びの、しまったプロジェクトのまとまりの見出し（サイドバーのアーカイブ済みのチャットと同じ形）。要対応でプロジェクトを絞っているとき
   * （要対応だけ × プロジェクト別。しまったものは並べない）だけ隠す（一覧の上に・プロジェクト内は、要対応がオンでもすべてのプロジェクトを並べる）
   */
  const toggleArchived = () => setShowArchived(!showArchived);
  const archivedHead = shape.archivedHead && (
    <FoldHead look={FOLD_ROW} className="archived-projects-head" icon={Archive} open={showArchived} onToggle={toggleArchived} label="アーカイブしたプロジェクト" count={archived.length} />
  );
  /** タグに合うプロジェクトがないとき・要対応でプロジェクトを絞っていてひとつもないときの知らせ */
  const waitingEmpty =
    shape.notice === "tag"
      ? tagEmptyNotice
      : shape.notice === "waiting" && (
          <div className="waiting-empty">
            <p className="empty-note chat-search-empty">要対応のチャットはありません</p>
            <button className="chat-row ghost" onClick={() => setWaitingOnly(false)}>
              すべてのチャットを表示
            </button>
          </div>
        );
  // 一覧の上に: 一覧の上に待っているチャットのまとまり（並べ方は状態順 / プロジェクト別）を置き、その下はすべてのプロジェクト（プロジェクト内の上には WorkspacePage が置く）
  const topInbox = shape.topInbox === null ? null : <WaitingInbox variant="top" order={shape.topInbox} />;
  return <ProjectList nav={nav} shape={shape} chats={chats} groups={groups} onNewProject={onNewProject} archivedHead={archivedHead} waitingEmpty={waitingEmpty} topInbox={topInbox} selectionBar={selectionBar} />;
}
