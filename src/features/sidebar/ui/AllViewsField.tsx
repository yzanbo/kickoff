import { useCommandKeys } from "@/foundation/ui/commands";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { NAV_ROWS_SHOWN_LABEL, NEW_CHAT_ROW_LABEL } from "./AllViewRows";
import { storage } from "./storage";
import { useAllViewsShown } from "./useAllViewsShown";

/** 設定の「表示」の、左のサイドバーの上に出す新しいチャットと「全」の行（上の段の右クリックのメニューと同じチェック） */
export function AllViewsField() {
  const { views, isShown, setShown } = useAllViewsShown();
  const [newChatShown, setNewChatShown] = useSetting(storage.settings.newChatShown);
  const paletteKeys = useCommandKeys("palette.open");
  const newChatKeys = useCommandKeys("chat.new");
  return (
    <Field
      as="div"
      label={NAV_ROWS_SHOWN_LABEL}
      help={`左のサイドバーの上に並べる行です。新しいチャットを隠しても、${newChatKeys ? `${newChatKeys}・` : ""}プロジェクトの見出しの＋から始められます。隠した「全」の画面も${paletteKeys ? ` ${paletteKeys} の` : "「検索・移動」の"}「〜を開く」から開けます。サイドバーの上の行（検索も）の右クリックでも切り替えられます。`}
    >
      <CheckField label={NEW_CHAT_ROW_LABEL} checked={newChatShown} onChange={setNewChatShown} />
      {views.map((v) => (
        <CheckField key={v.id} label={v.label} checked={isShown(v)} onChange={(on) => setShown(v, on)} />
      ))}
    </Field>
  );
}
