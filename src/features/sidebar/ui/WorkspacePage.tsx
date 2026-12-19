import { Archive, Folder } from "lucide-react";
import { Fragment, memo, useState } from "react";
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
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { RowBudgetScope, useProgressivePage } from "@/foundation/ui/hooks/useProgressiveRows";
import { useChatDragging } from "@/features/chatList/ui";
import { NO_CHATS, useChatStates, useChatsWithChildrenByProject, useChildChats } from "@/features/chat/ui";
import { stateCounts } from "@shared/chat/stateCounts";
import { chatListSettings, headShownField, pinnedKey, useChatLayout, type ChatBucket } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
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
import { workspaceHeads } from "./sidebarHeads";
import { familyCounts, familyIndex } from "./familyCounts";
import { BucketTree } from "./BucketTree";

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
  const list = useWorkspaceRows({ projectId: project.id, chats, counted, groupIds: groups.map((g) => g.id), ungroupedAt: sections.ungroupedAt, searchAll, collapsed });
  const { query, setQuery, keyword, stateFilter, setStateFilter, filtering } = list.filter;
  // 子チャット（親ごと。サイドバーの一覧には並べず、親の行の中に開閉で出す。アーカイブ済みはサイドバーの表示の切り替えに従う）
  const [showArchivedChats] = useSetting(chatListSettings.showArchived);
  const childChats = useChildChats({ archived: showArchivedChats });
  // 一覧を開いた直後（まとめ方・並び順・開閉・アーカイブ済みを出すか・チャットが届いたかが変わったとき）は画面に入る数の行だけを描き、
  // 最初の描画のあとに残りを描く（見えていない裏のページは初めは描かない）
  const rowBudget = useProgressivePage(`${grouping}/${order}/${collapsed ? 1 : 0}/${showArchivedChats ? 1 : 0}/${chats.length > 0 ? 1 : 0}`, hidden);
  // 「アーカイブ済み」へ落とすとアーカイブ・見出しの下の一覧へ落とすと戻す・ほかのプロジェクトのチャットを落とすと移す（どれも確かめてから）
  const drops = useWorkspaceDrops(project);
  const chatDragging = useChatDragging();
  const rows = useChatRowRenderer();
  // 同じまとまりの中のチャットの行をドラッグで並べ替える（手動の並び。最近順・状態順なら手動に切り替わる）
  const rowReorder = useChatRowReorder(project.id, chats, !collapsed);

  // 自分で作ったグループを作り始める入力欄
  const [creating, setCreating] = useState(false);
  const startCreate = () => {
    if (collapsed) toggleCollapsed();
    // 作ったグループが見えるよう、グループでまとめる表示にする
    if (grouping !== "group") setGrouping("group");
    setCreating(true);
  };

  // まとまり（グループ別のグループ・No Group、作業場所別の作業場所、タスク別のタスク）の中の行で隠す項目（見出しと同じことを言うため。グループは自分で作ったグループの見出しを出しているときだけ）
  const headField = list.layout.grouping === "group" && !list.layout.showGroups ? null : headShownField(list.layout.grouping);
  // 要対応・固定（まとまりの外）の行は、どのグループ・作業場所かがわかるようチップを残す。要対応の行の後ろには下書きを並べない
  const renderRow = (chat: Chat, bucket?: ChatBucket<PlacedDraft>) => renderChat(chat, bucket, bucket?.kind === "waiting");
  // inWaiting: 要対応のまとまりの中の行（親の下の子も）。並べ替えない（落とすと見えていないグループの中の並びが変わり、手動の並びに切り替わるため）。
  // parentPlace: 親の行の中の子の行なら、親の行の置き場（undefined = いちばん外の行）。
  // headTask: 子の行の上のタスク別の見出しのタスクの番号（子はほかのタスクにつながることがあるので、行ごとに比べる）
  const renderChat = (chat: Chat, bucket: ChatBucket<PlacedDraft> | undefined, inWaiting: boolean, parentPlace?: string, headTask?: number) => {
    const nested = parentPlace !== undefined;
    // 行の置き場: いちばん外の行は要対応か一覧か、子の行は親の行の置き場に親の ID を足した道筋（"waiting/18/19" = 要対応の 18 の下の 19 の下）。
    // 同じチャットは要対応と一覧・絞り込みで親の外に並べた行と親の下・2 か所に出る親の下にも出るので、名前の変更の入力欄・メニューの印・
    // 並べ替えの線と子にする枠は、置き場とチャットで引いて押した行・重ねた行にだけ出す（同じ置き場に同じチャットは 1 つしかない）
    const place = parentPlace ?? (inWaiting ? "waiting" : "list");
    const outside = inWaiting || bucket?.key === pinnedKey(project.id);
    // タスク別では、まとまりの外でない行は自分のタスクの見出し（中の固定・状態の小見出しも）の下にある。子の行は親の見出しの下
    const head = nested ? headTask : list.layout.grouping === "task" && !outside ? chat.task?.number : undefined;
    return (
      <Fragment key={chat.id}>
        {rows.renderRow(chat, {
          place,
          // 子チャットは親の行の中にだけ置く（開閉と数。孫・ひ孫も同じ形で）
          after: <ChildChatRows parentId={chat.id} parentArchived={chat.archived_at !== null} childrenOf={childChats} renderRow={(child) => renderChat(child, undefined, inWaiting, `${place}/${chat.id}`, head)} />,
          reorder: inWaiting ? undefined : rowReorder(chat, place),
          // タスクは見出しと同じタスクのときだけ、名前に番号と状態を重ねない
          hide: outside ? undefined : headField === "task" ? (head !== undefined && chat.task?.number === head ? "task" : undefined) : (headField ?? undefined),
          // 状態・要対応で絞ると子チャットも親の外に 1 行で並ぶので、子チャットだと分かるバッジを付ける
          childMark: stateFilter !== null || list.filter.waitingOnly,
        })}
        {/* 手動の並びで、タブの列でこのチャットのすぐ後ろにある下書き（タブの位置に合わせる。useDraftPlacement） */}
        {!inWaiting && list.draftsAfter.get(chat.id)?.map((d) => <DraftRow key={`${d.panel}:${d.key}`} draft={d} />)}
      </Fragment>
    );
  };
  // 共通は、チャットがなければ案内（CommonChatsEmpty）の「新しいチャット」だけを出す（一覧の「最初のチャットを始める」と二重にしない）
  const commonEmpty = isCommonProject(project) && list.counts.chats === 0;
  const mainEmpty = commonEmpty ? () => null : list.layout.mainEmpty;
  const tone = projectTone(project);
  const heads = workspaceHeads({ projectId: project.id, ...list.layout, mainEmpty, draftCounts: list.counts.drafts, colors, sections, drops, familyCountsOf: (list) => familyCounts(list, families, pending), chatDragging });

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
          <BucketTree buckets={list.buckets} heads={heads} renderRow={renderRow} renderDrafts={(drafts) => <DraftRows drafts={drafts} />} place="sidebar" forceOpen={filtering} />
        </RowBudgetScope>
        {/* アーカイブ済みのまとまりがない（まだない・隠している）ときも、チャットをドラッグしている間だけ同じ場所に落とし先を出す */}
        {!list.buckets.some((b) => b.kind === "archived") && chatDragging && (
          <div className={cx("chat-row ghost archive-drop", drops.archiveDrop.over && (drops.archiveDrop.blocked ? "drop-blocked" : "drop-target"))} {...drops.archiveDrop.props}>
            <Archive size={13} aria-hidden /> アーカイブ済みへ（落とすとアーカイブ）
          </div>
        )}
      </Collapse>
      {sections.menuElement}
      {colors.menuElement}
      {rows.menuElement}
    </section>
  );
});
