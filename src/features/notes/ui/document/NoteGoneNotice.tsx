import { discardLeave, listLeave } from "@/foundation/ui/document/leaveLocal";
import { copyClipboardText } from "@/foundation/ui/kit/ClipboardItems";

// 書きかけのまま、ノートがゴミ箱に入った・消えた: もう保存する先がないので、写すか捨てるかを選んでもらう（捨てたら trashedNoteTabs.ts がタブを閉じる）
export function NoteGoneNotice({ text, noteKey }: { text(): string; noteKey: string }) {
  return (
    <div className="note-gone" role="status">
      <p>このノートはゴミ箱に入ったか、消されました。書きかけは保存できません。</p>
      <div className="note-gone-actions">
        <button className="btn" onClick={() => void copyClipboardText(text())}>
          書いた文をコピー
        </button>
        <button className="btn" onClick={() => discardLeave(listLeave((e) => e.key === noteKey))}>
          書きかけを捨てる
        </button>
      </div>
    </div>
  );
}
