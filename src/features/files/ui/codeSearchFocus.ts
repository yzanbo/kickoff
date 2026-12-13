// ⌘⇧F でツールパネルの検索の欄にピントを置く頼み（コマンド files.codeSearch が検索の画面を見せてから頼む）と、フォルダー内を検索する頼み。
// もう開いている検索欄には知らせで、これから開く検索欄（画面を移った直後）は描いたときに受け取る

import { Search } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { createRequest } from "@/foundation/ui/store";
import { open } from "@/foundation/ui/navigation/open";
import { inToolPanelWindow, openNoProjectsGuide, projectInView } from "@/features/projects/ui";

/** 頼みを覚えておく時間（検索の画面が開かなかったとき、あとで開いた検索欄で急に文を選ばないように） */
const TTL_MS = 3000;

/** 検索欄にピントを置いて、書いてある文を選ぶ頼み（take で受け取る・peek は一覧を隠している EditorTab が検索の欄を出すかを決める） */
export const codeSearchFocus = createRequest(TTL_MS);

/**
 * フォルダーの右クリックの「フォルダー内を検索」の頼み（含めるファイルをそのフォルダーにする）。ツールパネルのファイルと検索は別の部品なので、
 * 検索へ移ってから描いた検索の画面の EditorTab が受け取る
 */
export const folderSearch = createRequest<{ projectId: number; folder: string }>(TTL_MS);

/**
 * ⌘⇧F: 開いている（なければサイドバーで選んでいる）プロジェクトのツールパネルで検索を見せ、検索の欄にピントを置く（チャットの中の文言の全文検索は palette.contentSearch）。
 * 別ウィンドウでは、ツールパネルの別ウィンドウならそのウィンドウで、ほかは本体のウィンドウを前に出して本体で
 */
export const codeSearchCommand = commands.item({
  id: "files.codeSearch",
  title: "プロジェクトのファイルの中を探す",
  group: "操作",
  icon: Search,
  keywords: "ぷろじぇくとのふぁいるのなかをさがす purojekutonofairunonakawosagasu けんさく kensaku さがす sagasu ふぁいる fairu こーど koodo コード search find in files grep code",
  keys: "mod+shift+f",
  windows: "both",
  fromPopout: "main",
  run: ({ window, projectId }) => {
    if (window === "popout" && !inToolPanelWindow()) return false;
    const target = projectInView(projectId);
    if (target === undefined) return openNoProjectsGuide();
    open({ kind: "projectView", projectId: target, view: "search" });
    codeSearchFocus.ask(true);
  },
});
