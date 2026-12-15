import type { MouseEvent, ReactNode } from "react";
import { ClipboardItems } from "@/foundation/ui/kit/ClipboardItems";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { HandOffItems, pickedInCode, type PickedCode } from "@/features/attachments/ui";
import { useMainChat } from "@/features/chat/ui";
import { codeEditOf, codeSelectionOf, type ReplaceSelection } from "@/foundation/ui/code/codeSelection";

/**
 * 開いたときの様子: 選んだ行の引用（なければ空）・ファイルのフルパス・コピーする文・選んだ行のコードと行（パスを含めてコピー。行を選んでいなければ null）・
 * 選んでいる所の書き換え方（編集の部品のときだけ。切り取り・貼り付け。読むだけの中身なら null）
 */
interface CodeMenuSource {
  quote: string;
  path: string;
  copy: string;
  code: PickedCode["code"] | null;
  replace: ReplaceSelection | null;
}

/**
 * コードの行（`[data-quote-path]` の中。ファイルの中身の編集の部品・読むだけの表、ツールパネル・別ウィンドウの「変更」「履歴」の差分）の右クリックのメニュー。
 * 編集の部品（Monaco）も自分のメニューは出さず、どこでもこのメニューにそろえる（ほかの右クリックと同じ見た目）。
 * 「AI に渡す」の渡し先（HandOffItems。選んでいれば、パスと行番号付きのコードの引用を新しいチャット・ほかのチャットなどへ。
 * ツールパネル・別ウィンドウなら、いま見ている / このチャット・子チャットと「パスを〜に追加」= dir からのフルパスも）と「クリップボード」の組
 * （ClipboardItems: 切り取り・コピー・パスを含めてコピー（行を選んでいれば `パス:12-14` と行のコード）・パスをコピー・貼り付け。切り取り・貼り付けは編集の部品だけ）
 */
export function useCodeMenu({ projectId, dir }: { projectId: number; dir: string | undefined }): {
  onContextMenu: (e: MouseEvent<HTMLElement>) => void;
  element: ReactNode;
} {
  // 足す先のチャット（ツールパネル・別ウィンドウ）がなく、選んでもいなければ、渡し先が 1 つもない（visibleHandOffTargets）ので「AI に渡す」の組を出さない
  const mainChat = useMainChat();
  const menu = useContextMenu<CodeMenuSource>();
  const shown = menu.menu;
  const handOff = shown !== null && (mainChat !== null || shown.value.quote !== "");
  const replace = shown?.value.replace ?? null;
  return {
    onContextMenu: (e) => {
      // 見出しなど、自分のメニューを出す所は任せる
      if (e.defaultPrevented) return;
      const section = (e.target as Element).closest<HTMLElement>("[data-quote-path]");
      const rel = section?.dataset.quotePath;
      if (!section || !rel || !e.currentTarget.contains(section)) return;
      const picked = pickedInCode(section);
      // 編集の部品（Monaco）の選択はページの選択にならないので、部品から選んだ文を読む
      const copy = codeSelectionOf(section)?.text ?? window.getSelection()?.toString() ?? "";
      menu.open(e, { quote: picked?.quote ?? "", path: dir ? `${dir}/${rel}` : rel, copy, code: picked?.code ?? null, replace: codeEditOf(section) });
    },
    element: shown && (
      <PopupMenu at={shown.at} label="コードの操作" onClose={menu.close}>
        {handOff && (
          <>
            <HandOffItems item={{ projectId, what: "選んだ行の引用", text: shown.value.quote, path: shown.value.path }} />
            <div className="menu-separator" role="separator" />
          </>
        )}
        <ClipboardItems
          text={shown.value.copy}
          selection={shown.value.code?.text ?? shown.value.copy}
          path={shown.value.path}
          lines={shown.value.code?.lines ?? null}
          onCut={replace ? () => replace("") : undefined}
          onPaste={replace ?? undefined}
        />
      </PopupMenu>
    ),
  };
}
