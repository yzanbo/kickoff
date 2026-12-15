// 前の中身との違いの表示（見るだけ: data-quote-path を付けず、AI に渡す道とコピーから外す）
import { Eye, EyeOff, RotateCcw, X } from "lucide-react";
import type { AiConfigFormat, AiConfigSnapshotContent } from "@shared/aiConfig/types";
import { UnifiedDiff } from "@/foundation/ui/diff/DiffTable";
import { formatFullDateTime } from "@/foundation/ui/lib/time";
import { buildSnapshotDiffLines } from "./secretMaskModel";

const EMPTY_TOKENS = new Map();

interface Props {
  snapshot: AiConfigSnapshotContent;
  currentContent: string;
  format: AiConfigFormat;
  maskSecrets: boolean;
  revealed: boolean;
  restoring: boolean;
  onToggleReveal(): void;
  onRestore(): void;
  onClose(): void;
}

export function AiConfigHistoryView({
  snapshot,
  currentContent,
  format,
  maskSecrets,
  revealed,
  restoring,
  onToggleReveal,
  onRestore,
  onClose,
}: Props) {
  const lines = buildSnapshotDiffLines(snapshot.content, currentContent, format, maskSecrets, revealed);
  const label = snapshot.meta.initial
    ? "初めの中身"
    : snapshot.meta.deleted
      ? "消したときの中身"
      : formatFullDateTime(snapshot.meta.saved_at);

  return (
    <div className="aiconfig-history">
      <div className="aiconfig-history-bar">
        <div className="aiconfig-history-title">
          <strong>前の中身との違い</strong>
          <span className="muted small">
            {label}（{formatFullDateTime(snapshot.meta.saved_at)}）
          </span>
        </div>
        <div className="aiconfig-history-actions">
          {maskSecrets && (
            <button type="button" className="btn" data-size="sm" onClick={onToggleReveal} title={revealed ? "秘密を伏せる" : "秘密を見せる"}>
              {revealed ? <EyeOff size={13} /> : <Eye size={13} />}
              {revealed ? "伏せる" : "見せる"}
            </button>
          )}
          <button type="button" className="btn btn-primary" data-size="sm" disabled={restoring} onClick={onRestore}>
            <RotateCcw size={13} />
            この中身に戻す
          </button>
          <button type="button" className="btn" data-size="sm" onClick={onClose}>
            <X size={13} />
            閉じる
          </button>
        </div>
      </div>
      {snapshot.meta.unrestorable_files.length > 0 && (
        <div className="aiconfig-notice" role="status">
          戻せないファイル（1MB 超・バイナリ）: {snapshot.meta.unrestorable_files.join("・")}
        </div>
      )}
      <p className="muted small aiconfig-history-note">
        見るだけの表示です（コピーしたいときは元に戻してからエディタで行ってください）。
      </p>
      {/* data-quote-path を付けないことで、チャットに追加・右クリックコピーの対象から外す */}
      <div className="aiconfig-history-diff">
        <UnifiedDiff lines={lines} tokensOf={EMPTY_TOKENS} />
      </div>
    </div>
  );
}
