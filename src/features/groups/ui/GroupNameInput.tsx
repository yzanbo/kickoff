import { CHAT_GROUP_NAME_MAX, type ChatGroup } from "@shared/groups/types";
import { InlineName } from "@/foundation/ui/kit/InlineName";

/** グループの名前をその場で書く欄（サイドバーの見出しと、ボードの列・レーンの見出しで共通）。group を渡すとその名前を変える欄、省くと新しいグループの欄 */
export function GroupNameInput({ group, onSubmit, onCancel }: { group?: Pick<ChatGroup, "name">; onSubmit: (name: string) => void; onCancel: () => void }) {
  return <InlineName initial={group?.name} placeholder={group ? undefined : "グループ名（例: コードレビュー）"} maxLength={CHAT_GROUP_NAME_MAX} onSubmit={onSubmit} onCancel={onCancel} />;
}
