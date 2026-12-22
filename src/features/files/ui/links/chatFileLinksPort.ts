// チャットの拡張点 chatFileLinks の files の実装（ui/contributes.ts が登録する）: 作業場所のファイルの一覧から、会話の中のファイルのリンクを作って配る
import { readSetting } from "@/foundation/ui/storage";
import { chatSettings, type ChatFileLinksPort, type ChatFileSource } from "@/features/chat/ui";
import { isCommonProjectId } from "@/features/projects/ui";
import { FileLinksProvider } from "./FileLinksProvider";
import { fileLinksFor, useFileLinks, type FileLinkSource } from "./useFileLinks";

/** リンクの元は files が作ったものだけ */
const own = (source: ChatFileSource) => source as FileLinkSource;

export const filesChatFileLinks: ChatFileLinksPort = {
  Provider: FileLinksProvider,
  useSource: useFileLinks,
  sourceFor: (place, files, scope) =>
    fileLinksFor({
      files,
      root: place.root,
      projectId: place.projectId,
      worktree: place.worktree,
      chatId: place.chatId,
      common: isCommonProjectId(place.projectId),
      setting: readSetting(chatSettings.fileOpenIn),
      scope,
    }),
  // チップはいまの一覧の名前で出し（作業場所のフォルダはそのときのもの。変更カードの絶対パスも作業場所の中として読む）、押すと開けないと知らせる
  goneSource: (current, root, tell) => {
    const links = own(current);
    return {
      index: { ...links.index, root: root ?? links.index.root },
      place: links.place,
      open: tell,
      openInEditor: links.openInEditor && tell,
      openInWindow: links.openInWindow && tell,
      openChanges: tell,
      ...(links.scope ? { scope: { label: links.scope.label, openInToolPanel: links.scope.openInToolPanel && tell } } : {}),
    } satisfies FileLinkSource;
  },
};
