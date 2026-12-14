import { lineLocation, textWithPath } from "@/foundation/ui/lib/pathCopy";
import { reportFailure } from "./ask";
import { MenuItem } from "./PopupMenu";

export const copyClipboardText = (text: string) => navigator.clipboard.writeText(text).catch(reportFailure("コピーできませんでした"));

/**
 * 右クリックのメニューの、見出し「クリップボード」の組: 切り取り（onCut を渡したとき）・コピー・パスを含めてコピー・パスをコピー・貼り付け（onPaste を渡したとき）。
 * text = コピーする文（空なら押せない）、selection = パスを含めてコピーする選択部分（既定は text。題名の欄の全体のように、選んでいない文は含めない）、
 * path = ファイルのフルパス（null ならパスの 2 つを出さない）、lines = 選択部分の行（分かれば `パス:12-14` にする）。
 * 切り取り・コピー・貼り付けは選んだ文に効く（何も選んでいなければ呼ぶ側が行を渡す）ので、アプリのメニューの ⌘X・⌘C・⌘V と同じ操作としてキーを添える
 */
export function ClipboardItems({
  text,
  selection = text,
  path,
  lines = null,
  onCut,
  onPaste,
  pasteFromClipboard,
}: {
  text: string;
  selection?: string;
  path: string | null;
  lines?: { from: number; to: number } | null;
  onCut?: () => void;
  /** 画像なども貼れる部品は、読み取りから自分で行う */
  pasteFromClipboard?: () => void;
  onPaste?: (text: string) => void;
}) {
  return (
    <>
      <div className="menu-label">クリップボード</div>
      {onCut && (
        <MenuItem disabled={!text} command="app.cut" onSelect={() => void navigator.clipboard.writeText(text).then(onCut, reportFailure("切り取れませんでした"))}>
          切り取り
        </MenuItem>
      )}
      <MenuItem disabled={!text} command="app.copy" onSelect={() => void copyClipboardText(text)}>
        コピー
      </MenuItem>
      {path && (
        <>
          <MenuItem
            disabled={!selection.trim()}
            title="選択部分の前に、ファイルのフルパス（分かれば行番号も）を付けてコピーします"
            onSelect={() => void copyClipboardText(textWithPath(lineLocation(path, lines), selection))}
          >
            パスを含めてコピー
          </MenuItem>
          <MenuItem title="ファイルのフルパスをコピーします" onSelect={() => void copyClipboardText(path)}>
            パスをコピー
          </MenuItem>
        </>
      )}
      {onPaste && (
        <MenuItem command="app.paste" onSelect={pasteFromClipboard ?? (() => void navigator.clipboard.readText().then(onPaste, reportFailure("貼り付けられませんでした")))}>
          貼り付け
        </MenuItem>
      )}
    </>
  );
}
