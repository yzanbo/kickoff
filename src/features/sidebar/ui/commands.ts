// サイドバーのコマンド: ⌘B 開閉・⌃Tab ⌥⌘← → 前後のプロジェクト・⌃1〜9 n 番目のプロジェクト・次・前のチャットを開く
import { PanelLeft } from "lucide-react";
import { commandHandler, commands, digitKeys } from "@/foundation/ui/commands";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";

/** プロジェクトを移る操作（useProjectNav が置く）: step は前後（wrap = 端まで来たら反対の端へ）、at は n 番目（0 から） */
export type ProjectMove = { step: -1 | 1; wrap: boolean; vertical: boolean } | { at: number };
export const projectMoves = commandHandler<[move: ProjectMove]>();

/** 次・前のチャットを開く操作（Sidebar が置く。step: 1 で次・-1 で前） */
export const chatSteps = commandHandler<[step: 1 | -1]>();

/** ⌥⌘↑ ↓ は縦スライドのときだけ（useProjectNav が vertical を断る） */
const arrowStep = (step: -1 | 1, vertical: boolean) => () => projectMoves.run({ step, wrap: false, vertical });

export const sidebarCommands = [
  commands.item({
    id: "sidebar.toggle",
    title: "サイドバーの開閉",
    group: "操作",
    icon: PanelLeft,
    keywords: "さいどばーのかいへい saidobaanokaihei さいどばー saidoba saidobaa かいへい kaihei ひらく hiraku とじる tojiru かくす kakusu sidebar toggle",
    keys: "mod+b",
    run: () => writeSetting(storage.settings.open, !readSetting(storage.settings.open)),
  }),
  // ⌃Tab で次、⌃⇧Tab で前（ブラウザのタブと同じく、端まで来たら反対の端へ回る）
  commands.item({ id: "sidebar.nextProject", title: "次のプロジェクト", keys: "ctrl+Tab", windows: "both", run: () => projectMoves.run({ step: 1, wrap: true, vertical: false }) }),
  commands.item({ id: "sidebar.prevProject", title: "前のプロジェクト", keys: "ctrl+shift+Tab", windows: "both", run: () => projectMoves.run({ step: -1, wrap: true, vertical: false }) }),
  commands.item({ id: "sidebar.nextProjectArrow", title: "次のプロジェクト", keys: "mod+alt+ArrowRight", windows: "both", run: arrowStep(1, false) }),
  commands.item({ id: "sidebar.prevProjectArrow", title: "前のプロジェクト", keys: "mod+alt+ArrowLeft", windows: "both", run: arrowStep(-1, false) }),
  commands.item({ id: "sidebar.nextProjectVertical", title: "次のプロジェクト（縦スライド）", keys: "mod+alt+ArrowDown", windows: "both", run: arrowStep(1, true) }),
  commands.item({ id: "sidebar.prevProjectVertical", title: "前のプロジェクト（縦スライド）", keys: "mod+alt+ArrowUp", windows: "both", run: arrowStep(-1, true) }),
  commands.item({
    id: "sidebar.projectN",
    title: "n 番目のプロジェクト",
    keys: digitKeys("ctrl"),
    digits: true,
    windows: "both",
    run: ({ digit }) => digit !== undefined && projectMoves.run({ at: digit }),
  }),
  // 既定はキーなし（利用者が付ける）
  commands.item({ id: "sidebar.openNextChat", title: "次のチャットを開く", run: () => chatSteps.run(1) }),
  commands.item({ id: "sidebar.openPreviousChat", title: "前のチャットを開く", run: () => chatSteps.run(-1) }),
];
