// 1 つの種類の一覧（行と見出しの文は、データを持つ機能のコアが作る。ここは種類を知らずに描く）
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { storageKindOf, type StorageItem, type StorageKind, type StorageKindSummary, type StorageOverview } from "@shared/storage/types";
import { formatBytes } from "@shared/foundation/text/bytes";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useQuery } from "@/foundation/ui/query/useQuery";
import { CommandLine } from "@/foundation/ui/kit/CommandLine";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { alert } from "@/foundation/ui/kit/ask";
import { askDialog } from "@/foundation/ui/kit/openDialog";
import { ProgressiveItems } from "@/foundation/ui/kit/ProgressiveRows";
import { storageApi } from "./api";
import { MeasuredLine } from "./MeasuredLine";
import { StorageRemovalNotes } from "./StorageRemovalNotes";
import { StorageRemoveDialog } from "./StorageRemoveDialog";
import { chosenBytes, chosenOf, itemKey, itemSizeText, KIND_TONES, kindNotes, kindSizeText, sectionsOf, selectableIn } from "./storageModel";

export function StorageKindList({ summary, overview, done, onBack }: { summary: StorageKindSummary; overview: StorageOverview; done: string | null; onBack: () => void }) {
  const { kind } = summary;
  // 測り終えた・消し終えた知らせが続けて届くので、読み直しは 1 つずつにまとめる
  const { data, error } = useQuery(["storage-kind", kind], () => storageApi("GET /api/storage/kinds/:kind", { params: { kind } }), { refetchOn: { storage: true }, dedupe: "trailing" });
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const pick = (items: readonly StorageItem[], on: boolean) => {
    const keys = items.map(itemKey);
    setPicked(on ? new Set([...picked, ...keys]) : new Set([...picked].filter((k) => !keys.includes(k))));
  };
  const removable = storageKindOf(kind).removal !== "none";
  const chosen = chosenOf(data?.items ?? [], picked);
  const notes = [...(data?.notes ?? []), ...(summary.freeable_unknown ? ["消すと空く量を測れないので、使用量で数えています（本体と共有している分も入ります）。"] : [])];
  return (
    <section className="section storage-usage">
      <button type="button" className="link-button hover-bg storage-back" onClick={onBack}>
        <ArrowLeft size={14} aria-hidden />
        ストレージ
      </button>
      <div className="storage-total">
        <span className="storage-swatch" data-tone={KIND_TONES[kind]} aria-hidden />
        <h2 className="storage-kind-title">{storageKindOf(kind).label}</h2>
        <span className="storage-size">{kindSizeText(summary)}</span>
        <MeasuredLine kinds={[summary]} measuredAt={summary.measured_at} onMeasure={() => storageApi("POST /api/storage/measure", { body: { kinds: [kind] } })} />
      </div>
      <StorageRemovalNotes overview={overview} done={done} />
      {[...notes, ...kindNotes({ ...summary, measuring: false })].map((note) => (
        <p key={note} className="muted small">
          {note}
        </p>
      ))}
      <ErrorText message={error?.message} />
      {data === undefined && !error && <p className="muted small">読み込み中…</p>}
      {data &&
        sectionsOf(data).map(({ group, items, bytes }) => (
          <div key={group?.id ?? ""} className="storage-group">
            {group && (
              <h3 className="storage-group-head">
                {group.label} <span className="muted small">{`${items.length} 個・約 ${formatBytes(bytes)}`}</span>
                {removable && group.select_all && <SelectAll items={selectableIn(items)} picked={picked} onPick={pick} />}
              </h3>
            )}
            <ul className="storage-list">
              <ProgressiveItems items={items} render={(item) => <ItemRow key={itemKey(item)} kind={kind} item={item} picked={picked.has(itemKey(item))} onPick={removable ? (on) => pick([item], on) : null} />} />
            </ul>
          </div>
        ))}
      {removable && data && data.items.length > 0 && <RemoveBar kind={kind} chosen={chosen} removing={overview.removal !== null} onStarted={() => setPicked(new Set())} />}
    </section>
  );
}

function SelectAll({ items, picked, onPick }: { items: readonly StorageItem[]; picked: ReadonlySet<string>; onPick: (items: readonly StorageItem[], on: boolean) => void }) {
  const all = items.every((i) => picked.has(itemKey(i)));
  if (items.length === 0) return null;
  return (
    <button type="button" className="btn" data-size="sm" onClick={() => onPick(items, !all)}>
      {all ? "選択を外す" : "すべて選ぶ"}
    </button>
  );
}

/** 選んだ数・大きさと［消す…］（消している間は、ほかのものを消し始めない） */
function RemoveBar({ kind, chosen, removing, onStarted }: { kind: StorageKind; chosen: readonly StorageItem[]; removing: boolean; onStarted: () => void }) {
  const { busy, error, run } = useAction();
  const bytes = chosenBytes(chosen);
  const ask = async () => {
    const check = await storageApi("POST /api/storage/check", { body: { targets: chosen.map(({ source, id }) => ({ source, id })) } });
    if (check.seen.length === 0) return alert("選んだものは、もうありませんでした");
    if (await askDialog<boolean>((done) => <StorageRemoveDialog kind={kind} bytes={bytes} check={check} onDone={done} />)) onStarted();
  };
  return (
    <div className="storage-remove-bar">
      <ErrorText message={error} />
      <span className="muted small">{chosen.length === 0 ? "消すものを選んでください" : `${chosen.length} 件を選択中・約 ${formatBytes(bytes)}`}</span>
      <button type="button" className="btn btn-danger" disabled={chosen.length === 0 || removing || busy !== null} onClick={() => void run("check", ask)}>
        消す…
      </button>
    </div>
  );
}

/** onPick が null なら、見るだけの種類 */
function ItemRow({ kind, item, picked, onPick }: { kind: StorageKind; item: StorageItem; picked: boolean; onPick: ((on: boolean) => void) | null }) {
  const { main, sub } = itemSizeText(kind, item.size);
  return (
    <li className="storage-item">
      {onPick && <input type="checkbox" checked={picked && item.blocked === null} disabled={item.blocked !== null} aria-label={`「${item.label}」を選ぶ`} onChange={(e) => onPick(e.target.checked)} />}
      <div className="storage-item-main">
        <span className="storage-item-name" title={item.label}>
          {item.label}
        </span>
        <div className="storage-item-facts muted small">
          {item.facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </div>
        {item.blocked && <span className="storage-item-blocked small">{item.blocked}</span>}
        {item.command && <CommandLine command={item.command} />}
      </div>
      <div className="storage-item-size">
        <span className="storage-size">{main}</span>
        {sub && <span className="muted small">{sub}</span>}
      </div>
    </li>
  );
}
