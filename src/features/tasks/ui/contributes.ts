// tasks が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { lazyPart } from "@/foundation/ui/points";
import { chatMenuActions, type ChatMenuActionProps } from "@/features/chatList/ui";
import { toolViewContributions } from "@/features/projects/ui";
import { tasksView } from "./projectViews";

export const contributes = [
  // ツールパネル・チャットの右の欄の「タスク」の画面（ツールバーのアイコンと、開く・閉じるの項目も）
  ...toolViewContributions(tasksView),
  // チャットの右クリックの「タスクにつなぐ…」「ほかのタスクにつなぎ替える…」「タスクから外す」
  chatMenuActions.item({
    id: "tasks.link",
    order: 10,
    Items: lazyPart<ChatMenuActionProps>(() => import("./chatMenu/TaskChatMenuItems").then((m) => ({ default: m.TaskChatMenuItems }))),
  }),
];
