import { X } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";

/** 履歴の見方を変えている間の帯（「ファイル: パス ✕」「比べる … ✕」）。✕ で元の見方に戻る */
export function HistoryBand({ label, text, closeLabel, onClose }: { label: string; text: string; closeLabel: string; onClose: () => void }) {
  return (
    <header className="commit-line bar">
      <span className="history-band-label">{label}</span>
      <span className="commit-line-subject" title={text}>
        {text}
      </span>
      <IconButton icon={X} label={closeLabel} iconSize={14} onClick={onClose} />
    </header>
  );
}
