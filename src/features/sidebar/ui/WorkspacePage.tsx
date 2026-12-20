import { Archive, Folder } from "lucide-react";
import { Fragment, memo, useLayoutEffect, useState, type ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import type { ChatGroup } from "@shared/groups/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { projectTone } from "@/features/projects/ui";
import { groupsApi } from "@/features/groups/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { RowBudgetScope, useProgressivePage } from "@/foundation/ui/hooks/useProgressiveRows";
import { useChatDragging, useChatLayout } from "@/features/chatList/ui";
import { NO_CHATS, useChatStates, useChatsWithChildrenByProject } from "@/features/chat/ui";
import { stateCounts } from "@shared/chat/stateCounts";
import { ChildChatRows } from "./ChildChatRows";
import { useGroupSections } from "./useGroupSections";
import { DraftRow, DraftRows } from "./DraftRows";
import { useWorkspaceRows } from "./useWorkspaceRows";
import { useChatRowReorder } from "./useChatRowReorder";
import { WorkspaceHead } from "./WorkspaceHead";
import { CommonChatsEmpty } from "./CommonChatsEmpty";
import { useSidebarBucketColors } from "./bucketColor";
import { useWorkspaceDrops } from "./useWorkspaceDrops";
import { useChatRowRenderer } from "./useChatRowRenderer";
import { StartChatGuide, workspaceHeads } from "./sidebarHeads";
import { familyCounts, familyIndex } from "./familyCounts";
import { BucketTree } from "./BucketTree";
import type { RowEntry } from "./rowTableModel";
import { pageTableId } from "./rowOrderModel";
import { projectFold } from "./sidebarFrameModel";
import { rowTables } from "./sidebarStores";

// プロジェクトを切り替えても、中身の変わらないページは描き直さない
export const WorkspacePage = memo(function WorkspacePage({
  project,
  chats,
  groups,
  hidden,
  collapsed,
  onCollapsedChange,
  headDrag,
  searchAll = "",
}: {
  project: Project;
  chats: Chat[];
  groups: ChatGroup[];
  hidden: boolean;
  /** チャット一覧を閉じているか（縦並びの「すべて閉じる・開く」で変えるので、外で持つ） */
  collapsed: boolean;
  onCollapsedChange: (projectId: number, collapsed: boolean) => void;
  /** 縦並びのとき: 見出しのカードをつかんでプロジェクトを並べ替える */
  headDrag?: { onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void };
  /** すべてのプロジェクトをまたぐ検索欄（縦並びの上）の検索語。プロジェクトの検索欄が空のときに使う */
  searchAll?: string;
}) {
  const route = useRoute();
  const { grouping, setGrouping, order } = useChatLayout();
  // 見出しのクリックでチャット一覧を開閉する
  const toggleCollapsed = () => onCollapsedChange(project.id, !collapsed);
  // 選んでいる = いまの画面がこのプロジェクト（カンバン・チャットなど）
  const isActive = routeProjectId(route) === project.id;
  // 要対応・状態ごとの数で数えるチャット（アーカイブしていないもの。子チャットも入れる）
  const counted = useChatsWithChildrenByProject()[project.id] ?? NO_CHATS;
  const { pending } = useChatStates();
  // 閉じたまとまりの見出しの状態ごとの数（子チャットも親のまとまりに数える）
  const families = familyIndex(counted);
  // まとまりの見出しの色（「まとまりを色付きで表示」のとき。タブの列のまとまりと同じ色）と、見出しの右クリックでの切り替え
  const colors = useSidebarBucketColors(grouping, project.id);
  const sections = useGroupSections({ project, groups, menuExtra: colors.menuItem });
  // 同じまとまりの中のチャットの行をドラッグで並べ替える（手動の並び。最近順・状態順なら手動に切り替わる。どの行で受けるかは行の表が範囲から決める）
  const rowReorder = useChatRowReorder(project.id, chats, !collapsed);
  const common = isCommonProject(project);
  const list = useWorkspaceRows({
    projectId: project.id,
    chats,
    counted,
    groupIds: groups.map((g) => g.id),
    ungroupedAt: sections.ungroupedAt,
    searchAll,
    collapsed,
    common,
    reorderScope: rowReorder.scope,
  });
  const { query, setQuery, keyword, stateFilter, setStateFilter } = list.filter;
  // 行の表を、キーの操作が読む登録先に置く（描いた直後。開閉はプロジェクトの p<ID>）
  useLayoutEffect(() => rowTables.set(pageTableId(project.id), { table: list.table, fold: projectFold(project.id) }), [project.id, list.table]);
  // 一覧を開いた直後（まとめ方・並び順・開閉・アーカイブ済みを出すか・チャットが届いたかが変わったとき）は画面に入る数の行だけを描き、
  // 最初の描画のあとに残りを描く（見えていない裏のページは初めは描かない）
  const rowBudget = useProgressivePage(`${grouping}/${order}/${collapsed ? 1 : 0}/${list.showArchived ? 1 : 0}/${chats.length > 0 ? 1 : 0}`, hidden);
  // 「アーカイブ済み」へ落とすとアーカイブ・見出しの下の一覧へ落とすと戻す・ほかのプロジェクトのチャットを落とすと移す（どれも確かめてから）
  const drops = useWorkspaceDrops(project);
  const chatDragging = useChatDragging();
  const rows = useChatRowRenderer();

  // 自分で作ったグループを作り始める入力欄
  const [creating, setCreating] = useState(false);
  const startCreate = () => {
    if (collapsed) toggleCollapsed();
    // 作ったグループが見えるよう、グループでまとめる表示にする
    if (grouping !== "group") setGrouping("group");
    setCreating(true);
  };

  // 行の表の 1 行（子の行も同じ関数で描く）。行の置き場・隠す項目・行の落とし先の種類・子のバッジ・行の後ろの下書き・子の行は行の表が決める
  const renderChat = (row: RowEntry): ReactNode => (
    <Fragment key={row.key}>
      {rows.renderRow(row, {
        // 子チャットは親の行の中にだけ置く（開閉と数。孫・ひ孫も同じ形で）
        after: <ChildChatRows parentId={row.chat.id} rows={row.children} childrenOf={list.childrenOf} renderRow={renderChat} />,
        reorder: row.drop ? rowReorder.propsFor(row.chat, row.key, row.drop) : undefined,
      })}
      {/* 手動の並びで、タブの列でこのチャットのすぐ後ろにある下書き（タブの位置に合わせる。useDraftPlacement） */}
      {row.draftsAfter.map((d) => (
        <DraftRow key={`${d.panel}:${d.key}`} draft={d} />
      ))}
    </Fragment>
  );
  // 共通は、チャットがなければ案内（CommonChatsEmpty）の「新しいチャット」だけを出す（一覧の「最初のチャットを始める」と二重にしない。行の表も案内を出さない）
  const commonEmpty = common && list.counts.chats === 0;
  const tone = projectTone(project);
  const heads = workspaceHeads({ projectId: project.id, draftCounts: list.draftCounts, colors, sections, drops, familyCountsOf: (list) => familyCounts(list, families, pending) });

  return (
    <section
      className={cx("workspace-page", tone.className, drops.projectDrop.over === project.id && (drops.projectDrop.blockedAt(project.id) ? "chat-drop-blocked" : "chat-drop-over"))}
      data-project-id={project.id}
      {...drops.projectDrop.propsFor(project.id)}
      aria-hidden={hidden}
      inert={hidden}
      style={tone.style}
    >
      <WorkspaceHead
        project={project}
        groups={groups}
        active={isActive}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        chatCount={list.counts.chats}
        counts={stateCounts(counted, pending)}
        stateFilter={stateFilter}
        onStateFilter={(next) => {
          setStateFilter(next);
          // 閉じているときに絞ったら、開いて見せる
          if (next && collapsed) toggleCollapsed();
        }}
        onCreateGroup={startCreate}
        headDrag={headDrag}
      />
      {/* チャット一覧（開閉で高さがなめらかに変わる） */}
      <Collapse open={!collapsed}>
        {/* 共通は、チャットがなくても枠を出し、何をする所かと始め方を出す */}
        {commonEmpty && <CommonChatsEmpty projectId={project.id} />}
        {list.counts.chats > 0 && <SearchField value={query} onChange={setQuery} placeholder="チャット名で検索" label={`${project.name} のチャットを検索`} />}
        {keyword && list.counts.visible === 0 && <p className="empty-note chat-search-empty">「{keyword}」に一致するチャットはありません</p>}
        {!keyword && stateFilter && list.counts.visible === 0 && <p className="empty-note chat-search-empty">{COLUMN_LOOKS[stateFilter].label}のチャットはありません</p>}
        {creating && (
          <div className="custom-group-head editing">
            <Folder size={13} aria-hidden />
            <InlineName
              placeholder="グループ名（例: コードレビュー）"
              onSubmit={(name) => {
                setCreating(false);
                void groupsApi.createGroup(project.id, name);
              }}
              onCancel={() => setCreating(false)}
            />
          </div>
        )}
        {/* 要対応 → いちばん上の下書き → 固定 → グループと「No Group」→ アーカイブ済み（最初に描く行の上限は、この順に配る） */}
        <RowBudgetScope value={rowBudget}>
          <BucketTree
            buckets={list.table.buckets}
            heads={heads}
            renderRow={renderChat}
            renderDrafts={(drafts) => <DraftRows drafts={drafts} />}
            startGuide={<StartChatGuide projectId={project.id} />}
            place="sidebar"
            forceOpen={list.table.forceOpen}
            dragging={chatDragging}
          />
        </RowBudgetScope>
        {/* アーカイブ済みのまとまりがない（まだない・隠している）ときも、チャットをドラッグしている間だけ同じ場所に落とし先を出す */}
        {!list.table.buckets.some((b) => b.bucket.kind === "archived") && chatDragging && (
          <div className={cx("chat-row ghost archive-drop", drops.archiveDrop.over && (drops.archiveDrop.blocked ? "drop-blocked" : "drop-target"))} {...drops.archiveDrop.props}>
            <Archive size={13} aria-hidden /> アーカイブ済みへ（落とすとアーカイブ）
          </div>
        )}
      </Collapse>
      {sections.menuElement}
      {colors.menuElement}
    </section>
  );
});
