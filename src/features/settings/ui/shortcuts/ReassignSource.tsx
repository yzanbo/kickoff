// 付け替えるかを待つ間に、行の下に出す付け替え元の説明: ぶつかる理由・「まとまり › 名前」・効く場所・いまのキー・付け替えたあとの相手のキーと「その行を見る」。
// 「その行を見る」はピントを動かさない（キーを覚える欄を開いたまま、付け替え元の行へ送って光らせる。戻って「付け替える」を押せるように）
import "./ReassignSource.css";
import type { KeyClash } from "@/foundation/ui/commands";
import { reassignSourceOf } from "./reassignModel";

export function ReassignSource({ clash, onShowRow }: { clash: KeyClash; onShowRow: (id: string) => void }) {
  const source = reassignSourceOf(clash);
  return (
    <span className="shortcut-reassign">
      <span>{clash.message}</span>
      <span className="shortcut-reassign-source">
        {source.path}（{source.where}・いまのキー {source.keys}）。{source.after}
        <button type="button" className="link-button" onMouseDown={(e) => e.preventDefault()} onClick={() => onShowRow(source.id)}>
          その行を見る
        </button>
      </span>
    </span>
  );
}
