// folderMove がアプリの根に置く物
import type { AppHost } from "@/foundation/ui/shell/points";
import { FolderMoveNotice } from "./FolderMoveNotice";

/** フォルダの引っ越しの知らせ（DB の控えの知らせ（order 105）と重なったら、そちらを上に出す） */
export const folderMoveNoticeHost: AppHost = { id: "folderMoveNotice", windows: "main", order: 104, Host: FolderMoveNotice };
