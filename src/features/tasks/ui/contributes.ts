// tasks が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { aiToolId } from "@shared/foundation/aiToolView";
import { PROPOSING_TOOLS, proposalMade, TASK_TOOLS, waitsMarkOf } from "@shared/tasks/tools";
import { taskPathNaming } from "@shared/tasks/pathNames";
import { keyItems } from "@/foundation/ui/commands";
import { lazyPart } from "@/foundation/ui/points";
import { openTargets } from "@/foundation/ui/navigation/open";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { pathNames } from "@/foundation/ui/pathNames";
import { panelSurfaces } from "@/features/panel/ui";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { appHosts } from "@/foundation/ui/shell/points";
import { chatMenuActions, chatTaskSources, type ChatMenuActionProps } from "@/features/chatList/ui";
import { aiToolViewItems } from "@/features/chat/ui";
import { toolRowViews, type ToolRowProps } from "@/features/conversation/ui";
import { projectHeaderItems, projectWindows, toolViewContributions } from "@/features/projects/ui";
import { noteTaskSources } from "@/features/notes/ui";
import { paletteSources } from "@/features/palette/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { userViewPopouts } from "@/features/userView/ui";
import { chatTaskSource } from "./chatTaskSource";
import { draftTasksHost } from "./draftTasks";
import { headerTasksItem } from "./headerTasks/headerTasksItem";
import { headerTasksCommand } from "./headerTasks/headerTasksKeys";
import { taskNoteSource } from "./noteTasks";
import { tasksKeys } from "./keys";
import { candidateFoldHost } from "./list/candidateFoldFollow";
import { foldMemoHosts } from "./list/foldMemo";
import { taskTarget } from "./openTargets";
import { taskAiItem, taskPaletteSource } from "./paletteSources";
import { taskRelatedPopout, taskRelatedTabPopout, taskRelatedTabUserView, taskRelatedUserView } from "./popoutKinds";
import { tasksView } from "./projectViews";
import { projectWindowHeads } from "./related/relatedRequests";
import { relatedSurface } from "./related/relatedSurface";
import { projectTaskPromptItems, projectTaskPromptSection } from "./settingsSections";
import { storage } from "./storage";
import { useTaskDraftCleanup } from "./stores";

/** ツールの結果が届いて、失敗していない（確かめのカード・つないだ行は、それまで出さない） */
const succeeded = ({ result }: ToolRowProps): boolean => result !== undefined && !result.is_error;

export const contributes = [
  appHosts.item(projectDraftCleanup("tasks.promptDraftCleanup", [storage.settings.promptDraft])),
  appHosts.item({ id: "tasks.draftCleanup", windows: "both", useEffect: useTaskDraftCleanup }),
  appHosts.item(draftTasksHost),
  // ツールパネルの「タスク」の画面（ツールバーのアイコンと、開く・閉じるの項目も）
  ...toolViewContributions(tasksView),
  // タスク関連ウィンドウ（タスクの画面から開いたものを並べる別ウィンドウ）と、その右のタブの欄
  popoutKinds.item(taskRelatedPopout),
  userViewPopouts.item(taskRelatedUserView),
  // そこから 1 つだけ外に出したタブの別ウィンドウ
  popoutKinds.item(taskRelatedTabPopout),
  userViewPopouts.item(taskRelatedTabUserView),
  panelSurfaces.item(relatedSurface),
  // プロジェクトを消すとき、一緒に確かめて閉じる
  projectWindows.item({ id: "tasks.related", heads: projectWindowHeads }),
  // プロジェクトの画面の見出しの、タスクの一覧のボタンと、それを開く・閉じるコマンド
  projectHeaderItems.item(headerTasksItem),
  headerTasksCommand,
  // 一覧のまとまりの一時的な開きと押して畳んだ印を、新しいチャットが見えたら作り直す（一覧が描かれていない間も。メインのウィンドウとツールパネルの別ウィンドウ）
  ...foldMemoHosts.map((h) => appHosts.item(h)),
  // タスク候補のフォルダの名前が変わった・なくなったら、開閉の覚えを付け替える
  appHosts.item(candidateFoldHost),
  // タスクを開く行き先（チャットの見出しの番号・状態のチップから。ツールパネルのタスクでその 1 件を開く）
  openTargets.item(taskTarget),
  // ⌘K の「タスク」（全プロジェクトの番号の付いたタスク。↵ はツールパネル・⌘↵ はタスクの画面の別ウィンドウでその 1 件を開く）
  paletteSources.item(taskPaletteSource),
  // AI の open_tool_view で開くタスク（⌘K の行と同じ所でその 1 件を開き、最近開いたものに AI が開いたと載せる）
  aiToolViewItems.item(taskAiItem),
  // チャットの右クリックの「タスクにつなぐ…」「ほかのタスクにつなぎ替える…」「タスクから外す」
  chatMenuActions.item({
    id: "tasks.link",
    order: 10,
    Items: lazyPart<ChatMenuActionProps>(() => import("./chatMenu/TaskChatMenuItems").then((m) => ({ default: m.TaskChatMenuItems }))),
  }),
  // タブの「タスク別」とボードのタスクのレーンに出すタスクの一覧（サイドバーの「タスクの状態別」では、下書きのつなぐタスクの状態）と、そこへ落としたチャットをつなぐ・外す
  chatTaskSources.item(chatTaskSource),
  // 決まった名前のフォルダとレビューのファイルを、画面では日本語の名前で見せる
  pathNames.item(taskPathNaming),
  // ノートの一覧の、タスクのフォルダと完了・取消にしたタスク候補の行の右の状態のバッジと、見つからないノートの探し直し（同じ番号のタスクのいまのフォルダ）
  noteTaskSources.item(taskNoteSource),
  // AI の propose_task と、作ったタスクへのつなぎ替えを確かめる create_task の行の下の、押す確かめのカード（まとまりを閉じていても出す。押したあとは結果の 1 行）
  ...PROPOSING_TOOLS.map((tool) =>
    toolRowViews.item({
      match: aiToolId(tool),
      Card: lazyPart<ToolRowProps>(() => import("./proposal/ToolCards").then((m) => ({ default: m.ProposalToolCard }))),
      hasCard: ({ result }) => proposalMade(result),
    }),
  ),
  // プロジェクト（共通も）の ⚙ の「タスクの頼み方」（1 件の画面のボタンで送る文のもと）
  settingsSections.item(projectTaskPromptSection),
  ...projectTaskPromptItems.map((i) => settingsItems.item(i)),
  // 1 件の画面のボタンのポップオーバーの、頼む文の欄のキー
  ...keyItems(tasksKeys),
  // AI の link_chat の行の下の「0063 につなぎました［外す］」「0063 から外しました」
  toolRowViews.item({
    match: aiToolId(TASK_TOOLS.link),
    Card: lazyPart<ToolRowProps>(() => import("./proposal/ToolCards").then((m) => ({ default: m.LinkToolCard }))),
    hasCard: (props) => succeeded(props) && typeof props.input.number === "number",
  }),
  // AI の edit_task の行の下の「0145 に 0126・0143 の完了待ちを付けました［外す］」（新しく付いた待ちがあるときだけ）
  toolRowViews.item({
    match: aiToolId(TASK_TOOLS.edit),
    Card: lazyPart<ToolRowProps>(() => import("./waits/WaitsToolCard").then((m) => ({ default: m.WaitsToolCard }))),
    hasCard: (props) => succeeded(props) && waitsMarkOf(props.content) !== null,
  }),
];
