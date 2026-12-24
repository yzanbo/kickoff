import "./WorkspacePage.css";
import { Archive, Folder } from "lucide-react";
import { Fragment, memo, type ReactNode } from "react";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import { cx } from "@/foundation/ui/lib/cx";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { RowBudgetScope } from "@/foundation/ui/hooks/useProgressiveRows";
import { targetMarkClass } from "@/features/chatList/ui";
import { GroupNameInput } from "@/features/groups/ui";
import { ChildChatRows } from "./ChildChatRows";
import { DraftRow, DraftRows } from "./DraftRows";
import { WorkspaceHead } from "./WorkspaceHead";
import { CommonChatsEmpty } from "./CommonChatsEmpty";
import { StartChatGuide } from "./sidebarHeads";
import { BucketTree } from "./BucketTree";
import type { RowEntry } from "./rowTableModel";
import { useWorkspacePage, type WorkspacePageInput } from "./useWorkspacePage";

/**
 * サイドバーの 1 つのプロジェクトのページ（見出しのカード・検索欄・まとまりと行の一覧）を描く。状態と操作は useWorkspacePage。
 * プロジェクトを切り替えても、中身の変わらないページは描き直さない
 */
export const WorkspacePage = memo(function WorkspacePage({
  headDrag,
  groupShown,
  ...input
}: WorkspacePageInput & {
  /** 縦並びのとき: 見出しのカードをつかんでプロジェクトを並べ替える */
  headDrag?: { onDragStart: (e: React.DragEvent) => void };
  /** スライドのとき: 見出しのカードにグループの名前を出す */
  groupShown?: boolean;
}) {
  const { project, groups, hidden, collapsed } = input;
  const page = useWorkspacePage(input);
  const { list, rows, rowReorder, drops } = page;
  const { query, setQuery, keyword } = list.filter;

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

  return (
    <section
      className={cx("workspace-page", page.tone.className, targetMarkClass(drops.projectDrop.mark, { ok: "chat-drop-over", blocked: "chat-drop-blocked" }))}
      data-project-id={project.id}
      {...drops.projectDrop.props}
      aria-hidden={hidden}
      inert={hidden}
      style={page.tone.style}
    >
      <WorkspaceHead
        project={project}
        groups={groups}
        active={page.isActive}
        collapsed={collapsed}
        onToggleCollapsed={page.toggleCollapsed}
        chatCount={list.counts.chats}
        counts={page.counts}
        stateFilter={page.stateFilter}
        onStateFilter={page.filterByState}
        onCreateGroup={page.creating.start}
        headDrag={headDrag}
        groupShown={groupShown}
      />
      {/* チャット一覧（開閉で高さがなめらかに変わる） */}
      <Collapse open={!collapsed}>
        {/* 共通は、チャットがなくても枠を出し、何をする所かと始め方を出す */}
        {page.commonEmpty && <CommonChatsEmpty projectId={project.id} />}
        {list.counts.chats > 0 && <SearchField value={query} onChange={setQuery} placeholder="チャット名で検索" label={`${project.name} のチャットを検索`} />}
        {keyword && list.counts.visible === 0 && <p className="empty-note chat-search-empty">「{keyword}」に一致するチャットはありません</p>}
        {!keyword && page.stateFilter && list.counts.visible === 0 && <p className="empty-note chat-search-empty">{COLUMN_LOOKS[page.stateFilter].label}のチャットはありません</p>}
        {page.creating.on && (
          <div className="custom-group-head editing">
            <Folder size={13} aria-hidden />
            <GroupNameInput onSubmit={page.creating.submit} onCancel={page.creating.cancel} />
          </div>
        )}
        {/* 要対応 → いちばん上の下書き → 固定 → グループと「No Chat Group」→ アーカイブ済み（最初に描く行の上限は、この順に配る） */}
        <RowBudgetScope value={page.rowBudget}>
          <BucketTree
            buckets={list.table.buckets}
            heads={page.heads}
            renderRow={renderChat}
            renderDrafts={(drafts) => <DraftRows drafts={drafts} />}
            startGuide={<StartChatGuide projectId={project.id} />}
            place="sidebar"
            forceOpen={list.table.forceOpen}
            dragging={page.chatDragging}
          />
        </RowBudgetScope>
        {/* アーカイブ済みのまとまりがない（まだない・隠している）ときも、チャットをドラッグしている間だけ同じ場所に落とし先を出す
            （ほかのウィンドウから運んだものは受けないので、このウィンドウで運んでいるときだけ） */}
        {!list.table.buckets.some((b) => b.bucket.kind === "archived") && page.chatDragging === "local" && (
          <div className={cx("chat-row ghost archive-drop", targetMarkClass(drops.archiveRow.mark))} {...drops.archiveRow.props}>
            <Archive size={13} aria-hidden /> アーカイブ済みへ（落とすとアーカイブ）
          </div>
        )}
      </Collapse>
      {page.sections.menuElement}
      {page.colors.menuElement}
    </section>
  );
});
