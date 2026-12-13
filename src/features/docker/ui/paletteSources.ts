// docker が ⌘K に出す探す対象: コンテナ（「Docker」の画面のサービス。画面の中の仲間・初めは ON。並びはブランチと DB のテーブルの間。行は ./paletteSource.tsx）と、AI の open_tool_view で開くサービス
import type { PaletteViewSource } from "@/features/palette/ui";
import { defineAiToolViewItem } from "@/features/chat/ui";
import { openViewFromPalette } from "@/features/projects/ui";
import { containerRecentRef, dockerServiceRequest } from "./dockerPaletteModel";
import { useContainerSection } from "./paletteSource";
import { dockerView } from "./projectViews";

export const containerPaletteSource: PaletteViewSource = { id: "containers", label: "コンテナ", order: 125, byDefault: true, useSection: useContainerSection };

/** AI の open_tool_view で開くサービス（⌘K の行の ↵ と同じく、その行までスクロールして光らせる。作業場所は compose のある所） */
export const containerAiItem = defineAiToolViewItem({
  kind: "container",
  open: (item, at) => openViewFromPalette(at.projectId, dockerView.id, dockerServiceRequest({ compose: item.compose, service: item.service })),
  recent: (item, at) => containerRecentRef(at.projectId, { compose: item.compose, service: item.service }, item.worktree),
});
