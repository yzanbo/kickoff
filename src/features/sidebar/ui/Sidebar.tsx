import "./Sidebar.css";
import "./SidebarBody.css";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { matchKeyOf, useCommandHandler } from "@/foundation/ui/commands";
import { useLayoutEffect } from "react";
import { PageVisible } from "@/foundation/ui/hooks/pageVisible";
import { markInteractive } from "@/foundation/ui/lib/bootMarks";
import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import { cx } from "@/foundation/ui/lib/cx";
import { useRoute } from "@/foundation/ui/navigation/router";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { ProjectNav } from "./ProjectNav";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import type { SidebarController } from "./useSidebar";
import { DropReceiverScope, useChatSelectionState, useDropReceiver, withChildChats } from "@/features/chatList/ui";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { PaneButton } from "@/features/panel/ui";
import { storage } from "./storage";
import { VIEW_SETTINGS } from "./viewSettings";
import { NavRows } from "./NavRows";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { rovingStep, stepItem } from "@/foundation/ui/kit/list/roving";
import { useProjects } from "@/features/projects/ui";
import { chatKeys, knownChat, toggleChatsRead, useChatsByProject, useChatsLoaded, useChildChats } from "@/features/chat/ui";
import { useGroupsOf } from "@/features/groups/ui";
import { sidebarKeys } from "./keys";
import { chatSteps } from "./commands";
import { SidebarSelectionContext } from "./sidebarSelection";
import { SidebarRowMenu } from "./SidebarRowMenu";
import { rangeOrder, spotOf, stepOrder, stepRow } from "./rowOrderModel";
import { sidebarRows } from "./sidebarStores";
import { focusedRowKey, focusRow, keepRowFocus } from "./rowFocus";
import { SIDEBAR_DROP_RULES } from "./sidebarDrops";
import type { RowKey } from "./rowKeyModel";

/** チャットの行を移るキーと、移って選ぶものに足すキー（sidebarKeys） */
const MOVE_KEYS = { next: sidebarKeys.nextChat, previous: sidebarKeys.previousChat };
const SELECT_KEYS = { next: sidebarKeys.selectNextChat, previous: sidebarKeys.selectPreviousChat };

interface Props {
  /** 開閉と幅（メインのウィンドウ）。なければ別ウィンドウのサイドバー（ウィンドウいっぱいに出し、開閉・幅のつまみ・信号機ボタンの行を置かない） */
  sidebar?: SidebarController;
  onNewChat: () => void;
  /** ⌘N の新しいチャットを始めるプロジェクト（開いているもの。なければサイドバーで選んでいるもの。プロジェクトがひとつもなければ undefined） */
  newChatProject: number | undefined;
  onSearch: () => void;
  onNewProject: () => void;
}

/**
 * 左のサイドバー（新しいチャット・「全」の画面の行（全プロジェクト・全ノートなど。表示にしたもの）・検索、プロジェクトごとのチャット一覧、設定）。要対応のオン / オフは一覧の上の見出しの「要対応」の行
 * （上の段は押すと開く・作るものだけにする）
 */
export function Sidebar({ sidebar, onNewChat, newChatProject, onSearch, onNewProject }: Props) {
  const route = useRoute();
  // チャット・下書きの落とし先の受け手（サイドバーの判断の表で決める）
  const drops = useDropReceiver(SIDEBAR_DROP_RULES);
  const { projects, loaded: projectsLoaded } = useProjects();
  // プロジェクトとチャットの一覧が初めて届いて描けたら、起動の時刻の記録に知らせる（app/bootMarks.ts）
  const chatsLoaded = useChatsLoaded();
  useLayoutEffect(() => {
    if (projectsLoaded && chatsLoaded) markInteractive("sidebar");
  }, [projectsLoaded, chatsLoaded]);
  // すべてのプロジェクトのチャット（アーカイブ済みは、一覧の下に出すときだけ）とグループ（スライドしたときにすぐ見えるよう、しまったプロジェクトの分も先に読み込む）
  const [showArchivedChats] = useSetting(VIEW_SETTINGS.showArchivedChats);
  const chats = useChatsByProject({ archived: showArchivedChats });
  const groupsOf = useGroupsOf(projects.map((p) => p.id));
  const groups = Object.fromEntries(projects.map((p) => [p.id, groupsOf(p.id)]));
  // チャットの複数選択（⌘ / Shift を押しながらクリック）。サイドバー全体で 1 つ。選び始めたときは、開いているチャットも選んだものに入れる（Finder と同じ）。
  // 子チャット（孫も）の行も選べる（親の下・要対応・状態で絞ったときの行。アーカイブ済みは一覧の下に出すときだけ）。
  // 範囲は見えている行の並び（2 か所に出るチャットは 2 回入る）で決め、押した行は行のキーでその並びの中の位置を引く
  const childChats = useChildChats({ archived: showArchivedChats });
  const selectable = withChildChats(chats, childChats);
  const selection = useChatSelectionState(
    Object.values(selectable).flatMap((list) => list.map((r) => r.id)),
    () => rangeOrder(sidebarRows()),
    route.name === "chat" ? route.chatId : null,
    (row) => () => spotOf(sidebarRows(), row as RowKey),
  );
  // チャットの行を移るキー（既定 ↑↓）で、チャットの行を移る（サイドバーにピントがあるとき。開く Space・名前を変える Enter は行のキー（ChatRow）。
  // 選ぶものに足すキー（既定 ⇧↑ / ⇧↓）は、移る前と移った先の行を選ぶものに足す）。既読と未読を切り替えるキー（既定 ⌘⇧U。チャットの画面と同じ）は、
  // 選んだチャット（選んでいなければピントのある行のチャット）を切り替える。移る先・切り替えるチャットは見えている行の並びと行のキーで決める
  useWindowEvent("keydown", (e) => {
    // 行が出したダイアログは、文書の中ではサイドバーの中にある（中で押したキーは、ダイアログのもの）
    const target = e.target instanceof Element ? e.target : null;
    if (!target?.closest(".sidebar-section") || target.closest("input, textarea, select, [role=menu], dialog")) return;
    const focused = focusedRowKey(target);
    if (matchKeyOf(e, chatKeys.readToggle)) {
      const rows = sidebarRows();
      const own = focused === null ? undefined : rows[spotOf(rows, focused)];
      const ids = selection.ids.size > 0 ? [...selection.ids] : own ? [own.chatId] : [];
      const picked = ids.flatMap((id) => knownChat(id) ?? []);
      if (picked.length === 0) return;
      e.preventDefault();
      if (focused !== null) keepRowFocus(focused);
      return void toggleChatsRead(picked);
    }
    const selectStep = rovingStep(e, SELECT_KEYS);
    const step = selectStep ?? rovingStep(e, MOVE_KEYS);
    if (step === null) return;
    // 開いた直後でまだ描いていない行があれば、先にすべて描く（移った先の行にピントを当てられるように）
    ensureAllRows();
    const rows = sidebarRows();
    const from = focused === null ? -1 : spotOf(rows, focused);
    // 移るキーは端で回り込む（最後の次は先頭。候補・メニューと同じ決まり）。選ぶものに足すキーは端で止まる（回り込むと離れた 2 か所が選ばれる。Finder と同じ）
    const next = stepRow(rows, from, step, selectStep === null);
    if (next === null) return;
    e.preventDefault();
    focusRow(next.key);
    if (selectStep !== null) {
      if (from >= 0) selection.add(rows[from].chatId, rows[from].key);
      selection.add(next.chatId, next.key);
    }
  });
  // 次・前のチャットを開く（既定はキーなし。commands.ts）: サイドバーに並ぶ順（同じチャットの 2 つ目からの行は除く）で、開いているチャットの隣を開く
  // （端では回り込み、開いていなければ先頭・最後。閉じていても開いたときと同じ並び）。メインのウィンドウのサイドバーだけが受ける
  useCommandHandler(
    chatSteps,
    (step) => {
      const next = stepItem(stepOrder(sidebarRows()), route.name === "chat" ? route.chatId : null, step);
      const chat = next === null ? undefined : knownChat(next);
      if (!chat) return false;
      openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id });
    },
    sidebar !== undefined,
  );
  const hidden = sidebar ? !sidebar.open : undefined;
  return (
    <aside ref={sidebar?.paneRef} className={cx("sidebar", !sidebar && "sidebar-window")} aria-hidden={hidden} inert={hidden}>
      {sidebar && <div className="sidebar-resizer" aria-label="サイドバーの幅を変える" {...sidebar.resizeHandle} />}
      {/* 一番上の行は macOS の信号機ボタンの行。右端に開閉のボタン（▾ で別ウィンドウ・既定の動き）を置き、残りはウィンドウのドラッグ領域 */}
      {sidebar && (
        <div className="sidebar-header">
          <SidebarButton sidebar={sidebar} className="titlebar-toggle" />
        </div>
      )}
      {/* 中身（メインのウィンドウではチャットの囲いと同じ囲い。上の信号機・開閉の行は囲いの外） */}
      <div className="sidebar-body">
      <PageVisible visible={!hidden}>
      <NavRows newChatProject={newChatProject} onNewChat={onNewChat} onSearch={onSearch} open={sidebar?.open ?? true} />
      {/* チャット・下書きの落とし先は、ここで受ける 1 つの受け手が決める（落とし先は登録して印を読むだけ） */}
      <nav className="sidebar-section" aria-label="プロジェクトとチャット" {...drops.rootProps}>
        <DropReceiverScope value={drops.owner}>
          <SidebarSelectionContext.Provider value={selection}>
            <ProjectNav chats={chats} selectable={selectable} groups={groups} onNewProject={onNewProject} />
            <SidebarRowMenu />
          </SidebarSelectionContext.Provider>
        </DropReceiverScope>
      </nav>
      </PageVisible>
      </div>
    </aside>
  );
}

/**
 * サイドバーの開閉のボタン（欄の開閉のボタン PaneButton。右上のツールパネルのボタンと同じ形）。アイコンは既定の動き（設定 buttonAction）をし、▾・右クリックで
 * 開閉・別ウィンドウ・既定の動きを選ぶ。別ウィンドウへ移すと、このウィンドウのサイドバーは閉じる（別ウィンドウの「左の欄に戻す」で戻せる）。
 * 閉じているときも左上に同じ形で置く（タイトルはその右から。layout.css の --app-titlebar-left-end）
 */
function SidebarButton({ sidebar, className }: { sidebar: SidebarController; className: string }) {
  const [action, setAction] = useSetting(storage.settings.buttonAction);
  const openWindow = () => {
    void openPopout({ kind: "sidebar" }, "サイドバー");
    if (sidebar.open) sidebar.toggle();
  };
  return (
    <PaneButton
      name="サイドバー"
      open={sidebar.open}
      command="sidebar.toggle"
      action={action}
      onActionChange={setAction}
      onToggle={sidebar.toggle}
      onWindow={canPopout() ? openWindow : undefined}
      openIcon={PanelLeftOpen}
      closeIcon={PanelLeftClose}
      size="xs"
      className={className}
    />
  );
}

/**
 * 閉じているときの「開く」ボタン。Electron のドラッグ領域（見出しなど）は後に書かれた要素が優先されるので、
 * 押せなくならないよう、画面のいちばん後ろに置く
 */
export function SidebarOpenButton({ sidebar }: { sidebar: SidebarController }) {
  if (sidebar.open) return null;
  return <SidebarButton sidebar={sidebar} className="titlebar-toggle fixed" />;
}
