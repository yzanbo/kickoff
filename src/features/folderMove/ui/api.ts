// フォルダの引っ越しの API の呼び手（取り決めは @shared/folderMove/contract.ts）と、知らせの店
import { folderMoveContract } from "@shared/folderMove/contract";
import type { FolderMoveStatus } from "@shared/folderMove/types";
import { client } from "@/foundation/ui/api/client";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";

export const folderMoveApi = client(folderMoveContract);

const statusStore = createStore<FolderMoveStatus>({
  load: () => folderMoveApi("GET /api/folder-move"),
  reloadOn: { folder_move: true },
});

/** フォルダの引っ越しの知らせ（この Mac のアプリの外では読まない） */
export const useFolderMoveStatus = () => useStore(statusStore, { active: inDesktopApp() });
