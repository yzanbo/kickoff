// tasks が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { aiToolId } from "@shared/foundation/aiToolView";
import { proposalIdOf, TASK_TOOLS } from "@shared/tasks/tools";
import { lazyPart } from "@/foundation/ui/points";
import { openTargets } from "@/foundation/ui/navigation/open";
import { chatMenuActions, type ChatMenuActionProps } from "@/features/chatList/ui";
import { toolRowViews, type ToolRowProps } from "@/features/conversation/ui";
import { toolViewContributions } from "@/features/projects/ui";
import { taskTarget } from "./openTargets";
import { tasksView } from "./projectViews";

/** ツールの結果が届いて、失敗していない（確かめのカード・つないだ行は、それまで出さない） */
const succeeded = ({ result }: ToolRowProps): boolean => result !== undefined && !result.is_error;

export const contributes = [
  // ツールパネル・チャットの右の欄の「タスク」の画面（ツールバーのアイコンと、開く・閉じるの項目も）
  ...toolViewContributions(tasksView),
  // タスクを開く行き先（チャットの見出しの番号・状態のチップから。ツールパネルのタスクでその 1 件を開く）
  openTargets.item(taskTarget),
  // チャットの右クリックの「タスクにつなぐ…」「ほかのタスクにつなぎ替える…」「タスクから外す」
  chatMenuActions.item({
    id: "tasks.link",
    order: 10,
    Items: lazyPart<ChatMenuActionProps>(() => import("./chatMenu/TaskChatMenuItems").then((m) => ({ default: m.TaskChatMenuItems }))),
  }),
  // AI の propose_task の行の下の、押す確かめのカード（まとまりを閉じていても出す。押したあとは結果の 1 行）
  toolRowViews.item({
    match: aiToolId(TASK_TOOLS.propose),
    Card: lazyPart<ToolRowProps>(() => import("./proposal/ToolCards").then((m) => ({ default: m.ProposalToolCard }))),
    hasCard: (props) => succeeded(props) && proposalIdOf(props.content) !== null,
  }),
  // AI の link_chat の行の下の「0063 につなぎました［外す］」「0063 から外しました」
  toolRowViews.item({
    match: aiToolId(TASK_TOOLS.link),
    Card: lazyPart<ToolRowProps>(() => import("./proposal/ToolCards").then((m) => ({ default: m.LinkToolCard }))),
    hasCard: (props) => succeeded(props) && typeof props.input.number === "number",
  }),
];
