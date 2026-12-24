import "./TabClusterHead.css";
import type { ReactNode } from "react";
import { usePopover } from "@/foundation/ui/kit/Popover";
import type { Chat } from "@shared/chat/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { askNewGroupName, confirmDeleteGroup, groupsApi } from "@/features/groups/ui";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";
import { ChevronLeft } from "lucide-react";
import { clusterInitial, type TabCluster } from "./tabClusters";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/chatPanel/ui/storage";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { NewChatItem, type NewChatPlace, TaskWaitMark, useChatStates } from "@/features/chat/ui";
import { cornerCounts } from "@shared/chat/stateCounts";
import { StateCornerCounts, cornerCountsSummary, StateChatsPopover, chatsByState, newChatPlaceOf } from "@/features/chatList/ui";

/**
 * タブのまとまりの頭（まとまりの色の名前のチップと、中のタブの数）。チップの角に、そのまとまり（グループ・作業場所）のチャットの状態ごとの数を重ね、
 * チップを押すと、まとまりのチャットを状態ごと（作業中 → 回答待ち → 未読）にまとめた一覧を開く（画面の見出しの状態ごとの数と同じ一覧。行でそのチャットのタブを開く）。
 * runs が undefined の「その他」（ブラウザなど）は押せないチップ。まとまりはプロジェクトごとなので、一覧の行にプロジェクト名は出さない。
 * まとめないときも、タブの列の左端に「チャット」のチップ（all）として置き、パネルのチャット全体の状態ごとの数と一覧を出す（タブの数は出さない）。
 * チップの右クリック（プロジェクトの分かるまとまりだけ）: いちばん上に、そのまとまり（グループ・No Chat Group・本体・ワークツリー）で始める「新しいチャット」
 * （どこで始めるかのバッジを添える。チャットの右クリックと同じ NewChatItem。onNewChat を渡したときだけ）・新しいグループを作成（グループ別のときだけ。作業場所別のチップはグループと関係がないので出さない）・
 * このグループをタブの列から隠す・表示する（自分で作ったグループのとき。useHiddenTabGroups）・表示するグループ / チャットのないグループを隠す（グループ別のとき）と
 * まとまりを色付きで表示（menuExtra）・このグループを削除（自分で作ったグループのとき。サイドバーと同じく確かめてから。中のチャットはグループなしに戻る）。
 * 自分で作ったグループのチップはつかんで並べ替えられる（dragProps。サイドバーのグループの並びも同じに変わる）。
 * チップは左右 2 つに区切った 1 つの丸いチップ: 左 = 名前（押すと一覧）、右 = タブを畳む・開く（onToggleCollapsed。ブラウザのタブのグループを畳むのと同じ。右クリックにも同じ項目）。
 * 右側は、開いているときは「‹」（チップへ畳む向き）、畳んでいるときは「3」（まとまりのタブの数 tabCount。表示中のタブを残しているかに関係なく同じ形。
 * 「+3」（隠れているタブの数）だと、表示中のタブを残しているときに「ほかにもある」と読めるため）。
 * タスクのまとまりは、名前の右に完了待ちの砂時計も出す（中のタブには出さないので、名前を省いているときも残す）。
 * count はサイドバーの見出しと同じ数え方のチャットの数（表示だけ消したタブは数えない。送る前の新しいチャット（下書き）は数える。チップの説明に出す）
 */
export function TabClusterHead({
  cluster,
  chats,
  onOpen,
  all = false,
  popoverTitle: givenPopoverTitle,
  collapsed = false,
  onToggleCollapsed,
  dragProps,
  count: givenCount,
  tabCount: givenTabCount,
  hidden = false,
  onToggleHidden,
  menuExtra,
  canCreateGroup = false,
  onNewChat,
}: {
  cluster: TabCluster;
  chats: Chat[] | undefined;
  onOpen: (chat: Chat) => void;
  all?: boolean;
  popoverTitle?: string;
  /** まとまりのタブを畳んでいるか（表示中のタブだけを残す） */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** チップをつかんでグループの並びを入れ替える（自分で作ったグループだけ。useClusterReorder の handle） */
  dragProps?: { draggable: boolean; onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void };
  /** チップの説明に出す数（サイドバーの見出しと同じ、まとまりのチャットの数） */
  count?: number;
  /** まとまりのタブの数（畳んだときにチップの右側に出す。表示中のタブも数える） */
  tabCount?: number;
  /** タブの列から隠したグループか（表示中のタブがあるので、畳んだ形で残している） */
  hidden?: boolean;
  /** 自分で作ったグループを、タブの列から隠す・出す（グループ別のとき。右クリックの項目） */
  onToggleHidden?: () => void;
  /** 右クリックのメニューの下に足す項目（グループ別のときの「表示するグループ」「チャットのないグループを隠す」） */
  menuExtra?: ReactNode;
  /** 右クリックに「新しいグループを作成…」を出す（グループ別のときだけ。作業場所別の本体・ブランチのチップでは出さない） */
  canCreateGroup?: boolean;
  /** 右クリックのいちばん上の「新しいチャット」（そのまとまりで始める。フォルダのない作業場所など、始められないまとまりでは出さない） */
  onNewChat?: (place: NewChatPlace) => void;
}) {
  const popoverTitle = givenPopoverTitle ?? `${cluster.label}のチャット`;
  const count = givenCount ?? cluster.tabs.length;
  const tabCount = givenTabCount ?? cluster.tabs.length;
  const { pending } = useChatStates();
  // チップを押すと開く、まとまりのチャットの一覧（チップの下に出す。タブの列に切り取られないよう top layer に出る）
  const { anchor: popoverAnchor, ...popover } = usePopover<HTMLSpanElement>();
  // チップの右クリックのメニュー（プロジェクトの分かるまとまりだけ。「その他」「チャット」のチップでは出さない）
  const menu = useContextMenu();
  const projectId = cluster.projectId;
  // そのまとまりで始める新しいチャットの作成先（グループ・No Chat Group・本体・ワークツリー。始められないまとまりは null）
  const newChatPlace = onNewChat ? newChatPlaceOf(cluster) : null;
  // 右クリックに出す項目があるか（作業場所別でタブのないチップは何も出さない）
  const hasMenu = Boolean(newChatPlace) || (onToggleCollapsed && cluster.tabs.length > 0) || canCreateGroup || Boolean(cluster.group) || Boolean(menuExtra);
  const openMenu = (e: React.MouseEvent) => {
    if (projectId === undefined || !hasMenu) return;
    // タブの列の何もないところの右クリック（「表示」のメニュー）に渡さない
    e.stopPropagation();
    menu.open(e);
  };
  const createGroup = async () => {
    if (projectId === undefined) return;
    const name = await askNewGroupName();
    if (name) await groupsApi.createGroup(projectId, name).catch(reportFailure("グループを作成できませんでした"));
  };
  // 自分で作ったグループのチップ（グループ別のとき）
  const group = cluster.group;
  const deleteGroup = async () => {
    if (!group) return;
    if (await confirmDeleteGroup({ name: group.name })) await groupsApi.deleteGroup(group.id).catch(reportFailure("グループを削除できませんでした"));
  };
  const counts = chats ? cornerCounts(chats, pending) : undefined;
  const countTitle = chats ? `チャット ${count} 件（サイドバーの見出しと同じ数）` : `タブ ${count} 個`;
  const summary = counts ? cornerCountsSummary(counts) : "";
  const title = summary ? `${cluster.title ?? cluster.label}（${summary}）` : cluster.title;
  // 「まとまりの名前を省略」のときは頭の 1 文字だけ（名前は乗せたときの説明に出る。まとめないときの「チャット」のチップは省かない）
  const [shortSetting] = useSetting(storage.settings.clusterShort);
  const short = shortSetting && !all;
  const nameText = (
    <>
      <span className="panel-tab-cluster-text">{short ? clusterInitial(cluster) : cluster.label}</span>
      <TaskWaitMark task={cluster.task} look="icon" className="panel-tab-cluster-wait" />
    </>
  );
  return (
    <span ref={popoverAnchor} className={cx("panel-tab-cluster", all && "all", dragProps && "draggable")} onContextMenu={openMenu} {...dragProps}>
      {/* 1 つの丸いチップを左右に区切る: 左 = 名前（押すと一覧）・右 = 畳む / 開く。角の状態ごとの数はチップ全体の角に重ねる */}
      <span className={cx("panel-tab-cluster-pill", collapsed && "collapsed", short && "short")}>
        {chats ? (
          <button type="button" className="panel-tab-cluster-name" title={`${title ?? cluster.label}・${countTitle}。押すと状態ごとのチャットを一覧する`} aria-expanded={popover.open} onClick={popover.toggle}>
            {nameText}
          </button>
        ) : (
          <span className="panel-tab-cluster-name" title={title ?? cluster.label}>
            {nameText}
          </span>
        )}
        {!all && onToggleCollapsed && (
          <button
            type="button"
            className="panel-tab-cluster-fold"
            aria-expanded={!collapsed}
            aria-label={hidden ? "タブの列に表示する（隠しているグループ）" : collapsed ? `タブを表示する（${tabCount} 個のタブを畳んでいます）` : "タブを畳む"}
            title={
              hidden
                ? "タブの列から隠しているグループです（表示中のタブだけを出しています）。押すとタブの列に戻します"
                : collapsed
                  ? `タブを表示する（${tabCount} 個のタブを畳んでいます）`
                  : "タブを畳む（表示中のタブは残す）"
            }
            onClick={onToggleCollapsed}
          >
            {collapsed ? tabCount : <ChevronLeft size={11} aria-hidden />}
          </button>
        )}
        {counts && <StateCornerCounts counts={counts} />}
      </span>
      {menu.menu && projectId !== undefined && (
        <PopupMenu at={menu.menu.at} label={`「${cluster.label}」の操作`} onClose={menu.close}>
          {newChatPlace && (
            <>
              <NewChatItem place={newChatPlace} branch={cluster.place?.name ?? null} sameAs="" onSelect={() => onNewChat?.(newChatPlace)} />
              {(onToggleCollapsed && cluster.tabs.length > 0) || canCreateGroup || cluster.group || menuExtra ? <div className="menu-separator" role="separator" /> : null}
            </>
          )}
          {onToggleCollapsed && cluster.tabs.length > 0 && (
            <>
              <MenuItem onSelect={onToggleCollapsed}>{collapsed ? "タブを表示する" : "タブを畳む"}</MenuItem>
              {(canCreateGroup || cluster.group || menuExtra) && <div className="menu-separator" role="separator" />}
            </>
          )}
          {canCreateGroup && (
            <MenuItem onSelect={() => void createGroup()} title="このプロジェクトに、自分で使うグループを作ります">
              新しいグループを作成…
            </MenuItem>
          )}
          {group && onToggleHidden && (
            <MenuItem
              onSelect={onToggleHidden}
              title={hidden ? "このグループのチップとタブを、タブの列に戻します" : "このグループのチップとタブを、タブの列に出さないようにします（チャットはそのまま。タブの列の「表示」から戻せます）"}
            >
              {hidden ? `「${group.name}」をタブの列に表示する` : `「${group.name}」をタブの列から隠す`}
            </MenuItem>
          )}
          {menuExtra && (
            <>
              {(canCreateGroup || (group && onToggleHidden)) && <div className="menu-separator" role="separator" />}
              {menuExtra}
            </>
          )}
          {group && (
            <>
              <div className="menu-separator" role="separator" />
              <MenuItem danger onSelect={() => void deleteGroup()} title={`グループを消します（中のチャットは消えず、「${NO_GROUP_LABEL}」に戻ります）`}>
                「{group.name}」を削除…
              </MenuItem>
            </>
          )}
        </PopupMenu>
      )}
      {popover.open && chats && (
        <StateChatsPopover
          title={popoverTitle}
          anchor={popoverAnchor}
          // まとまりのチャットをすべて（既読・アーカイブ済みも）状態ごとに並べる
          sections={chatsByState(chats, pending)}
          emptyText="チャットはありません"
          onOpen={onOpen}
          onClose={popover.close}
          className="cluster-chats-popover"
        />
      )}
    </span>
  );
}
