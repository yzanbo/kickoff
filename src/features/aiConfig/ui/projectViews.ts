// aiConfig がプロジェクトの画面の表（projectViews）に出す画面: AI の設定（Mac のアプリだけ・共通にも出す・作業場所に付いてくる）
import { SlidersHorizontal } from "lucide-react";
import { AI_CONFIG_VIEW_NAME } from "@shared/aiConfig/viewNames";
import { lazyPart } from "@/foundation/ui/points";
import type { ProjectViewContext, ProjectViewDef } from "@/features/projects/ui";

const AiConfigPaneLazy = lazyPart<ProjectViewContext>(() => import("./AiConfigPane").then((m) => ({ default: m.AiConfigPane })));

export const aiConfigView: ProjectViewDef = {
  ...AI_CONFIG_VIEW_NAME,
  icon: SlidersHorizontal,
  order: 45,
  group: "code",
  places: ["toolPanel"],
  desktopOnly: true,
  common: true,
  followsWorkplace: true,
  Page: AiConfigPaneLazy,
};
