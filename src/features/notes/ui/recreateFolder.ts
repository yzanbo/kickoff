// 元のフォルダが消えている間に、中へ新しく作ろうとしたときの確かめ（コアが 409 の FOLDER_MISSING で断る）
import { FOLDER_MISSING } from "@shared/notes/api";
import { ApiError } from "@/foundation/ui/api/http";
import { confirm } from "@/foundation/ui/kit/ask";

/**
 * 作る API を送り、元のフォルダが見つからないと断られたら、新しく作るかを聞いて送り直す（send の create_folder を true にする）。やめたら null。
 * ほかの失敗はそのまま投げる
 */
export async function askToRecreateFolder<T>(send: (create_folder: boolean) => Promise<T>): Promise<T | null> {
  try {
    return await send(false);
  } catch (e) {
    if (!(e instanceof ApiError && e.code === FOLDER_MISSING)) throw e;
    const answer = await confirm({
      title: "元のフォルダが見つかりません。新しく作りますか？",
      message: "元のフォルダが見つかったら、新しく作らずに元の場所へ戻してください。新しく作ったあとに戻すときは、同じ名前でぶつからないように、先に中身を移してください。",
      confirmLabel: "新しく作る",
    });
    return answer ? send(true) : null;
  }
}
