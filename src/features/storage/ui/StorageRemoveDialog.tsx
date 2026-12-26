// 選んだものを消す前の確かめ: 失うものと、いつ空くかを出し、ゴミ箱に入れるか、完全に消すかを選ぶ
import "./StorageRemoveDialog.css";
import { useState } from "react";
import { formatBytes } from "@shared/foundation/text/bytes";
import { storageKindOf, type StorageCheck, type StorageKind, type StorageRemoveHow } from "@shared/storage/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { storageApi } from "./api";

const HOW_LABELS: Record<StorageRemoveHow, string> = { trash: "ゴミ箱に入れる", purge: "完全に消す" };

export function StorageRemoveDialog({ kind, bytes, check, onDone }: { kind: StorageKind; bytes: number; check: StorageCheck; onDone: (started: boolean) => void }) {
  const [options, setOptions] = useState<readonly string[]>([]);
  const { busy, error, run } = useAction<StorageRemoveHow>();
  const hows: readonly StorageRemoveHow[] = storageKindOf(kind).removal === "both" ? ["trash", "purge"] : ["purge"];
  const { seen, notes } = check;
  const remove = async (how: StorageRemoveHow) => {
    const started = await run(how, () => storageApi("POST /api/storage/remove", { body: { how, targets: seen, options: [...options] } }), { keepBusy: true });
    if (started) onDone(true);
  };
  return (
    <Dialog
      title={seen.length === 1 ? `「${seen[0]!.label}」を消しますか？` : `${seen.length} 件を消しますか？`}
      size={540}
      focusSelf
      onClose={() => onDone(false)}
      actions={
        <DialogActions onCancel={() => onDone(false)}>
          {hows.map((how) => (
            <button key={how} type="button" className={how === "purge" ? "btn btn-danger" : "btn"} disabled={busy !== null} onClick={() => void remove(how)}>
              {HOW_LABELS[how]}
            </button>
          ))}
        </DialogActions>
      }
    >
      <div className="storage-remove">
        {bytes > 0 && <p>{`${storageKindOf(kind).label}・約 ${formatBytes(bytes)}`}</p>}
        {seen.length > 1 && (
          <ul className="storage-remove-names muted small">
            {seen.map(({ source, id, label }) => (
              <li key={`${source}\n${id}`}>{label}</li>
            ))}
          </ul>
        )}
        {notes.map(({ tone, text, items }) => (
          <div key={text} className="storage-remove-note" data-tone={tone}>
            {text}
            {items.length > 0 && (
              <ul>
                {items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {check.options.map(({ id, label, note }) => (
          <label key={id} className="storage-remove-option">
            <input type="checkbox" checked={options.includes(id)} onChange={(e) => setOptions(e.target.checked ? [...options, id] : options.filter((o) => o !== id))} />
            <span>
              {label}
              <span className="muted small">{note}</span>
            </span>
          </label>
        ))}
        <dl className="storage-remove-frees small">
          {hows.map((how) => (
            <div key={how}>
              <dt>{HOW_LABELS[how]}</dt>
              <dd className="muted">{check.frees[how]}</dd>
            </div>
          ))}
        </dl>
        <ErrorText message={error} />
      </div>
    </Dialog>
  );
}
