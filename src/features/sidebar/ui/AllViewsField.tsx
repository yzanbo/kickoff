import { useCommandKeys } from "@/foundation/ui/commands";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { ALL_VIEWS_SHOWN_LABEL } from "./AllViewRows";
import { useAllViewsShown } from "./useAllViewsShown";

/** 設定の「表示」の、左のサイドバーの上に出す「全」の行（上の段の右クリックのメニューと同じチェック） */
export function AllViewsField() {
  const { views, isShown, setShown } = useAllViewsShown();
  const paletteKeys = useCommandKeys("palette.open");
  return (
    <Field
      as="div"
      label={ALL_VIEWS_SHOWN_LABEL}
      help={`左のサイドバーの上に並べる、どのプロジェクトのものもまとめて見る画面です。隠した画面も${paletteKeys ? ` ${paletteKeys} の` : "「検索・移動」の"}「〜を開く」から開けます。サイドバーの上の行（新しいチャット・検索も）の右クリックでも切り替えられます。`}
    >
      {views.map((v) => (
        <CheckField key={v.id} label={v.label} checked={isShown(v)} onChange={(on) => setShown(v, on)} />
      ))}
    </Field>
  );
}
