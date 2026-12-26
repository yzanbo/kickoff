// 設定の「ストレージ」: 全体（合計・横棒・種類の行）と、押した種類の一覧を切り替える
import "./StorageUsage.css";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { formatBytes } from "@shared/foundation/text/bytes";
import { STORAGE_SECTION_NAME } from "@shared/storage/settingsNames";
import { storageKindOf, type StorageKind, type StorageKindSummary, type StorageOverview } from "@shared/storage/types";
import { SettingsItems } from "@/features/settings/ui";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useServerEvent } from "@/foundation/ui/api/events";
import { cx } from "@/foundation/ui/lib/cx";
import { storageApi, useStorageOverview } from "./api";
import { MeasuredLine } from "./MeasuredLine";
import { StorageKindList } from "./StorageKindList";
import { StorageRemovalNotes } from "./StorageRemovalNotes";
import { KIND_TONES, kindNotes, kindSizeText, totalOf } from "./storageModel";

export function StorageSettings() {
  return <SettingsItems scope="app" section={STORAGE_SECTION_NAME.id} />;
}

export function StorageUsage() {
  const { data, error } = useStorageOverview();
  const [opened, setOpened] = useState<StorageKind | null>(null);
  // 消し終えた種類がなくなると全体へ戻るので、結果の文は、画面が切り替わっても残るようにここで持つ（自分で移ったら消す）
  const [done, setDone] = useState<string | null>(null);
  useServerEvent("storage_removed", ({ text, clean }) => setDone(clean ? text : null));
  const open = (next: StorageKind | null) => {
    setOpened(next);
    setDone(null);
  };
  if (data === undefined) return error ? <ErrorText message={error} /> : <p className="muted">読み込み中…</p>;
  // 開いている間に中身がなくなった種類（消し終えたもの）は、全体へ戻る
  const kind = data.kinds.find((k) => k.kind === opened);
  if (kind) return <StorageKindList key={kind.kind} summary={kind} overview={data} done={done} onBack={() => open(null)} />;
  return (
    <>
      <ErrorText message={error} />
      <StorageKinds overview={data} done={done} onOpen={open} />
    </>
  );
}

function StorageKinds({ overview, done, onOpen }: { overview: StorageOverview; done: string | null; onOpen: (kind: StorageKind) => void }) {
  const total = totalOf(overview.kinds);
  return (
    <section className="section storage-usage">
      <div className="storage-total">
        <span className="storage-total-size">{formatBytes(total.bytes)}</span>
        <span className="muted small">{total.partial ? "計測できた分の合計" : "Kickoff 関連の合計"}</span>
        <MeasuredLine kinds={overview.kinds} measuredAt={overview.measured_at} onMeasure={() => storageApi("POST /api/storage/measure", { body: {} })} />
      </div>
      <StorageRemovalNotes overview={overview} done={done} />
      <StorageBar kinds={overview.kinds} />
      {total.external.length > 0 && <p className="muted small">{`${total.external.map((e) => `外付け（${e.disk}）に ${formatBytes(e.bytes)}`).join("、")}あります。消してもこの Mac の空きは増えないので、合計に入れていません。`}</p>}
      <ul className="storage-list">
        {overview.kinds.map((k) => (
          <li key={k.kind}>
            <KindRow summary={k} onOpen={() => onOpen(k.kind)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 種類ごとの割合（並びと色は決まっていて、測っている間に入れ替わらない。大きさは下の行にも文字で出す） */
function StorageBar({ kinds }: { kinds: readonly StorageKindSummary[] }) {
  const shown = kinds.filter((k) => (k.bytes ?? 0) > 0);
  return (
    <div className="storage-bar" role="img" aria-label="種類ごとの割合">
      {shown.map((k) => (
        <span key={k.kind} className="storage-bar-part" data-tone={KIND_TONES[k.kind]} style={{ flexGrow: k.bytes ?? 0 }} data-tip={`${storageKindOf(k.kind).label} ${kindSizeText(k)}`} />
      ))}
    </div>
  );
}

function KindRow({ summary, onOpen }: { summary: StorageKindSummary; onOpen: () => void }) {
  const notes = kindNotes(summary);
  return (
    <button type="button" className="storage-kind" onClick={onOpen}>
      <span className="storage-swatch" data-tone={KIND_TONES[summary.kind]} aria-hidden />
      <span className="storage-kind-name">{storageKindOf(summary.kind).label}</span>
      {notes.length > 0 && <span className="muted small">{notes.join("・")}</span>}
      <span className={cx("storage-size", summary.measuring && "storage-stale")}>{kindSizeText(summary)}</span>
      <ChevronRight size={14} className="muted" aria-hidden />
    </button>
  );
}
