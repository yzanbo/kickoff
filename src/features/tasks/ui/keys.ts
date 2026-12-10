// tasks のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf で読む）
import { localKey } from "@/foundation/ui/commands";

export const tasksKeys = {
  /** 1 件の画面のボタン（調べる・実行する・続ける）のポップオーバーの、頼む文の欄で始める（⇧Enter は改行。始められないときは何もしない） */
  start: localKey({ id: "tasks.start", title: "タスクを頼んで始める", keys: "Enter", where: "タスクの頼む文の欄", required: true }),
};
