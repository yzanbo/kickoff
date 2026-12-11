import { useCommandKeys } from "@/foundation/ui/commands";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { NAV_ROWS_SHOWN_LABEL, useNavRowsShown } from "./useNavRowsShown";

/** 設定の「表示」の、左のサイドバーの上に出す新しいチャットと「全」の行（上の段の右クリックのメニューと同じチェック） */
export function NavRowsField() {
  const { toggles } = useNavRowsShown();
  const paletteKeys = useCommandKeys("palette.open");
  const newChatKeys = useCommandKeys("chat.new");
  return (
    <Field
      as="div"
      label={NAV_ROWS_SHOWN_LABEL}
      help={`左のサイドバーの上に並べる行です。新しいチャットを隠しても、${newChatKeys ? `${newChatKeys}・` : ""}プロジェクトの見出しの＋から始められます。隠した「全」の画面も${paletteKeys ? ` ${paletteKeys} の` : "「検索・移動」の"}「〜を開く」から開けます。サイドバーの上の行（検索も）の右クリックでも切り替えられます。`}
    >
      {toggles.map((t) => (
        <CheckField key={t.key} label={t.label} checked={t.shown} onChange={t.setShown} />
      ))}
    </Field>
  );
}
