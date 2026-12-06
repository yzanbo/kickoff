import "./Sidebar.css";
import "./SidebarBody.css";
import { PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { KeyHint, matchKeyOf, useCommandHandler, useCommandShortcut } from "@/foundation/ui/commands";
import { useLayoutEffect } from "react";
import { markInteractive } from "@/foundation/ui/lib/bootMarks";
import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import { cx } from "@/foundation/ui/lib/cx";
import { useRoute } from "@/foundation/ui/navigation/router";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { ProjectNav } from "./ProjectNav";
import { chatListSettings } from "@/features/chatList/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import type { SidebarController } from "./useSidebar";
import { ChatSelectionContext, keepRowFocus, rowChatOrder, useChatSelectionState, visibleRows, withChildChats } from "@/features/chatList/ui";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { PaneButton } from "@/features/panel/ui";
import { storage } from "./storage";
import { NewChatButton } from "./NewChatButton";
import { AllViewRows, NavRows } from "./AllViewRows";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { rovingStep, stepIndex, stepItem } from "@/foundation/ui/kit/list/useRovingList";
import { useProjects } from "@/features/projects/ui";
import { chatKeys, knownChat, toggleChatsRead, useChatsByProject, useChatsLoaded, useChildChats } from "@/features/chat/ui";
import { useGroupsOf } from "@/features/groups/ui";
import { sidebarKeys } from "./keys";
import { chatSteps } from "./commands";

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
  const { projects, loaded: projectsLoaded } = useProjects();
  // プロジェクトとチャットの一覧が初めて届いて描けたら、起動の時刻の記録に知らせる（app/bootMarks.ts）
  const chatsLoaded = useChatsLoaded();
  useLayoutEffect(() => {
    if (projectsLoaded && chatsLoaded) markInteractive("sidebar");
  }, [projectsLoaded, chatsLoaded]);
  // すべてのプロジェクトのチャット（アーカイブ済みは、一覧の下に出すときだけ）とグループ（スライドしたときにすぐ見えるよう、しまったプロジェクトの分も先に読み込む）
  const [showArchivedChats] = useSetting(chatListSettings.showArchived);
  const chats = useChatsByProject({ archived: showArchivedChats });
  const groupsOf = useGroupsOf(projects.map((p) => p.id));
  const groups = Object.fromEntries(projects.map((p) => [p.id, groupsOf(p.id)]));
  // チャットの複数選択（⌘ / Shift を押しながらクリック）。サイドバー全体で 1 つ。選び始めたときは、開いているチャットも選んだものに入れる（Finder と同じ）。
  // 子チャット（孫も）の行も選べる（親の下・要対応・状態で絞ったときの行。アーカイブ済みは一覧の下に出すときだけ）
  const childChats = useChildChats({ archived: showArchivedChats });
  const selectable = withChildChats(chats, childChats);
  const selection = useChatSelectionState(
    Object.values(selectable).flatMap((list) => list.map((r) => r.id)),
    undefined,
    route.name === "chat" ? route.chatId : null,
  );
  // チャットの行を移るキー（既定 ↑↓）で、チャットの行を移る（サイドバーにピントがあるとき。開く Space・名前を変える Enter は行のキー（ChatRow）。
  // 選ぶものに足すキー（既定 ⇧↑ / ⇧↓）は、移る前と移った先の行を選ぶものに足す）。既読と未読を切り替えるキー（既定 ⌘⇧U。チャットの画面と同じ）は、
  // 選んだチャット（選んでいなければピントのある行のチャット）を切り替える
  useWindowEvent("keydown", (e) => {
    const target = e.target as HTMLElement | null;
    if (!target?.closest(".sidebar-section") || target.closest("input, textarea, select, [role=menu]")) return;
    if (matchKeyOf(e, chatKeys.readToggle)) {
      const row = target.closest<HTMLElement>("a.chat-row");
      const ids = selection.ids.size > 0 ? [...selection.ids] : [Number(row?.dataset.chatId)];
      const picked = ids.flatMap((id) => knownChat(id) ?? []);
      if (picked.length === 0) return;
      e.preventDefault();
      if (row) keepRowFocus(row);
      return void toggleChatsRead(picked);
    }
    const selectStep = rovingStep(e, SELECT_KEYS);
    const step = selectStep ?? rovingStep(e, MOVE_KEYS);
    if (step === null) return;
    // 開いた直後でまだ描いていない行があれば、先にすべて描く（最後の行まで移れるように）
    ensureAllRows();
    const rows = visibleRows();
    if (rows.length === 0) return;
    const current = rows.indexOf(target.closest<HTMLElement>("a.chat-row") as HTMLElement);
    // 移るキーは端で回り込む（最後の次は先頭。候補・メニューと同じ決まり）。選ぶものに足すキーは端で止まる（回り込むと離れた 2 か所が選ばれる。Finder と同じ）
    const next = rows[stepIndex(current, step, rows.length, selectStep === null)];
    e.preventDefault();
    next.focus();
    next.scrollIntoView({ block: "nearest" });
    if (selectStep !== null) {
      if (current >= 0) selection.add(Number(rows[current].dataset.chatId), rows[current]);
      selection.add(Number(next.dataset.chatId), next);
    }
  });
  // 次・前のチャットを開く（既定はキーなし。commands.ts）: サイドバーに並ぶ順で、開いているチャットの隣を開く（端では回り込み、開いていなければ先頭・最後。
  // 閉じていても開いたときと同じ並び）。メインのウィンドウのサイドバーだけが受ける
  useCommandHandler(
    chatSteps,
    (step) => {
      const root = document.querySelector("aside.sidebar");
      const next = root ? stepItem(rowChatOrder(root), route.name === "chat" ? route.chatId : null, step) : null;
      const chat = next === null ? undefined : knownChat(next);
      if (!chat) return false;
      openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id });
    },
    sidebar !== undefined,
  );
  const hidden = sidebar ? !sidebar.open : undefined;
  // 検索の行のキーは行の中のバッジで見せているので、読み上げにだけ添える
  const searchKeys = useCommandShortcut("palette.open")?.aria ?? undefined;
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
      <NavRows>
        <NewChatButton projectId={newChatProject} onClick={onNewChat} />
        <AllViewRows />
        <button className="nav-row" aria-keyshortcuts={searchKeys} onClick={onSearch}>
          <Search size={15} /> 検索 <KeyHint command="palette.open" />
        </button>
      </NavRows>
      <nav className="sidebar-section" aria-label="プロジェクトとチャット">
        <ChatSelectionContext.Provider value={selection}>
          <ProjectNav chats={chats} selectable={selectable} groups={groups} onNewProject={onNewProject} />
        </ChatSelectionContext.Provider>
      </nav>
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
