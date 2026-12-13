// worktrees が「全」の画面の表（allViews）に出す画面: 全変更（URL は #/changes。アイコンはツールバーの「変更」と同じ。変更と同じく、ブラウザでも出す）。既定は左のサイドバーに出さない
import { FileDiff } from "lucide-react";
import { GIT_VIEW_NAMES } from "@shared/git/viewNames";
import { lazyPart } from "@/foundation/ui/points";
import type { AllViewDef } from "@/features/projects/ui";

export const allChangesView: AllViewDef = {
  id: "changes",
  label: "全変更",
  reading: ["ぜんへんこう", "zenhenkou"],
  words: GIT_VIEW_NAMES.changes.words,
  icon: FileDiff,
  order: 50,
  defaultShown: false,
  Page: lazyPart(() => import("./AllChangesPage").then((m) => ({ default: m.AllChangesPage }))),
};
