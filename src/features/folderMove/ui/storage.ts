// folderMove の画面の保存（キーは kickoff:folderMove:<名前の kebab>）
import { defineSettings, record, single } from "@/foundation/ui/storage";

const marks = () => record((v): v is string => typeof v === "string");

export const storage = defineSettings("folderMove", {
  /** 保存の付け替えが済んだプロジェクト（ID → コアの済んだ印）。印が変わったら、もう一度当てる */
  applied: single(marks(), { ids: true }),
  /** 同じく、このウィンドウの sessionStorage の分（引っ越しのあとに起動し直しても、ウィンドウの保存は残っているため） */
  appliedHere: single(marks(), { ids: true, session: true }),
});
