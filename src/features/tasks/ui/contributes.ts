// tasks が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { toolViewContributions } from "@/features/projects/ui";
import { tasksView } from "./projectViews";

export const contributes = [
  // ツールパネル・チャットの右の欄の「タスク」の画面（ツールバーのアイコンと、開く・閉じるの項目も）
  ...toolViewContributions(tasksView),
];
