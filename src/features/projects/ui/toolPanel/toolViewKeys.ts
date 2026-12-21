// ツールパネルの開閉（⌥⌘B。⌘K にも出す）と、画面を開く・閉じる操作（キーの登録の一覧の項目。⌘K には出さず（画面の行がある）、利用者がキーを付けられる）。
// 画面の持ち主が ui/contributes.ts で toolViewContributions を出し（画面の表に入れるのと一緒に）、ツールバー（ToolBar）が受けて、ボタンを押したのと同じに動く。
// ⌘1〜⌘9 はツールバーの上から n 番目（並べ替えると付いていく）
import { commandHandler, commands, digitKeys } from "@/foundation/ui/commands";
import { projectViews, type ProjectViewDef } from "@/features/projects/ui/projectViews";
import { ToolPanelToggleIcon } from "./ToolPanelIcons";
import { toolPanelToggles } from "./useToolPanel";

/** ツールパネルの開閉（印は置く辺の向き） */
export const TOGGLE_TOOL_PANEL_COMMAND_ID = "projects.toggleToolPanel";

export const toggleToolPanelCommand = commands.item({
  id: TOGGLE_TOOL_PANEL_COMMAND_ID,
  title: "ツールパネルの開閉",
  group: "操作",
  icon: ToolPanelToggleIcon,
  keywords: "つーるぱねるのかいへい tsuurupanerunokaihei つーるぱねる tsuurupaneru tsurupaneru かいへい kaihei ひらく hiraku とじる tojiru つーるばー tsuuruba tool panel toolbar toggle",
  // ⌥ を押すと文字が変わるので、キーの位置で見る
  keys: "alt+mod+code:KeyB",
  evenIfHandled: true,
  run: () => toolPanelToggles.run(),
});

/** toolViews.<画面> の項目が呼ぶ（ツールバーが出ている間だけ置く。いまのプロジェクトで出せない画面は受けない） */
export const toolViewKeys = commandHandler<[view: string]>();

/** ツールパネルで「〜」を開く・閉じる項目の id（キーを覚える鍵なので、画面の名前から作る。ツールバーのアイコンも、この項目のキーを添える） */
export const toolViewCommandId = (view: string): string => `toolViews.${view}`;

/** 画面を表に入れ、ツールパネルに置ける画面なら「ツールパネルで「〜」を開く・閉じる」の項目も足す（id はキーを覚える鍵なので、画面の名前から作る） */
export const toolViewContributions = (def: ProjectViewDef) => [
  projectViews.item(def),
  ...(def.places.includes("toolPanel")
    ? [commands.item({ id: toolViewCommandId(def.id), title: `ツールパネルで「${def.label}」を開く・閉じる`, windows: "both", run: () => toolViewKeys.run(def.id) })]
    : []),
];

/** projects.toolViewN の項目が呼ぶ（ツールバーが出ている間だけ置く。at はツールバーの並びの位置（0 から）。その位置に画面がなければ受けない） */
export const toolViewNth = commandHandler<[at: number]>();

/**
 * ⌘1〜⌘9: ツールバーの上から n 番目の画面を開く・閉じる（アイコンを押したのと同じ）。ブラウザのページの中で押しても、ページが使わなければ
 * メニューから渡し直されるので効く。ツールバーのない別ウィンドウ（チャット・ノート・画面の別ウィンドウ）では何もしない
 */
export const toolViewNthCommand = commands.item({
  id: "projects.toolViewN",
  title: "ツールバーの n 番目の画面を開く・閉じる",
  keys: digitKeys("mod"),
  digits: true,
  windows: "both",
  run: ({ digit }) => digit !== undefined && toolViewNth.run(digit),
});
