import { useCommandKeys } from "@/foundation/ui/commands";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { NAV_ROWS_SHOWN_LABEL, useNavRowsShown } from "./useNavRowsShown";

/** 設定の「表示」でサイドバーの上の行を選ぶ欄（上の行の右クリックのメニューと同じチェック） */
export function NavRowsField() {
  const { toggles } = useNavRowsShown();
  const paletteKeys = useCommandKeys("palette.open");
  const newChatKeys = useCommandKeys("chat.new");
  return (
    <Field
      as="div"
      label={NAV_ROWS_SHOWN_LABEL}
      help={`表示中の行を右クリックしても切り替えられます。すべて隠したあとも、ここで表示に戻せます。新しいチャットは${newChatKeys ? `${newChatKeys} や` : ""}プロジェクトの見出しの＋から始められます。${paletteKeys ? ` ${paletteKeys} で検索を開けます。` : ""}「全」の画面は検索の「〜を開く」から開けます。`}
    >
      {toggles.map((t) => (
        <CheckField key={t.key} label={t.label} checked={t.shown} onChange={t.setShown} />
      ))}
    </Field>
  );
}
