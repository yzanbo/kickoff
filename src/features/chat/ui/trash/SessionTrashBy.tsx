// ゴミ箱の会話記録の行の「誰が消したか」（使われなくなったものは Kickoff が、設定の一覧から選んだものは利用者が入れる）
import { History, User } from "lucide-react";
import type { SessionTrashCause, TrashItem } from "@shared/trash/types";

const TITLES: Record<Exclude<SessionTrashCause, "picked">, string> = {
  switched: "長いチャットを直近の区切りだけの会話記録に乗り換えたので、古い会話記録を Kickoff が入れました",
  unused: "巻き戻し・AI の切り替え・チャットの削除などで、どのチャットも使わなくなったので、Kickoff が入れました",
};

export function SessionTrashBy({ item }: { item: Pick<TrashItem, "session_cause"> }) {
  if (item.session_cause === "picked") {
    return (
      <span className="trash-row-by" title="設定の「ゴミ箱と整理」で選んで入れました">
        <User size={12} aria-hidden />
        あなた
      </span>
    );
  }
  return (
    <span className="trash-row-by" title={item.session_cause ? TITLES[item.session_cause] : "使わなくなった会話記録を Kickoff が入れました"}>
      <History size={12} aria-hidden />
      Kickoff の片付け
    </span>
  );
}
