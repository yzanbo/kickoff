import { X } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";

/** 履歴の見方の行（見方を変えている間に出す。「ファイル: パス ✕」「比べる … ✕」）。✕ で元の見方に戻る */
export function HistoryViewRow({ label, text, closeLabel, onClose }: { label: string; text: string; closeLabel: string; onClose: () => void }) {
  return (
    <header className="commit-line bar">
      <span className="history-view-row-label">{label}</span>
      <span className="commit-line-subject" title={text}>
        {text}
      </span>
      <IconButton icon={X} label={closeLabel} iconSize={14} onClick={onClose} />
    </header>
  );
}
