// tasks が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { lazyPart } from "@/foundation/ui/points";
import { openTargets } from "@/foundation/ui/navigation/open";
import { chatMenuActions, type ChatMenuActionProps } from "@/features/chatList/ui";
import { toolViewContributions } from "@/features/projects/ui";
import { taskTarget } from "./openTargets";
import { tasksView } from "./projectViews";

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
];
