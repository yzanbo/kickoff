// 1 つの種類の一覧（行と見出しの文は、データを持つ機能のコアが作る。ここは種類を知らずに描く）
import { ArrowLeft } from "lucide-react";
import { storageKindOf, type StorageItem, type StorageKind, type StorageKindSummary, type StorageOverview } from "@shared/storage/types";
import { formatBytes } from "@shared/foundation/text/bytes";
import { useQuery } from "@/foundation/ui/query/useQuery";
import { CommandLine } from "@/foundation/ui/kit/CommandLine";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { ProgressiveItems } from "@/foundation/ui/kit/ProgressiveRows";
import { storageApi } from "./api";
import { MeasuredLine } from "./MeasuredLine";
import { itemSizeText, KIND_TONES, kindNotes, kindSizeText, sectionsOf } from "./storageModel";

export function StorageKindList({ summary, overview, onBack }: { summary: StorageKindSummary; overview: StorageOverview; onBack: () => void }) {
  const { kind } = summary;
  // 測り終えた・消し終えた知らせが続けて届くので、読み直しは 1 つずつにまとめる
  const { data, error } = useQuery(["storage-kind", kind], () => storageApi("GET /api/storage/kinds/:kind", { params: { kind } }), { refetchOn: { storage: true }, dedupe: "trailing" });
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
        <MeasuredLine overview={{ ...overview, kinds: [summary] }} onMeasure={() => storageApi("POST /api/storage/measure", { body: { kinds: [kind] } })} />
      </div>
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
              </h3>
            )}
            <ul className="storage-list">
              <ProgressiveItems items={items} render={(item) => <ItemRow key={`${item.source}\n${item.id}`} kind={kind} item={item} />} />
            </ul>
          </div>
        ))}
    </section>
  );
}

function ItemRow({ kind, item }: { kind: StorageKind; item: StorageItem }) {
  const { main, sub } = itemSizeText(kind, item.size);
  return (
    <li className="storage-item">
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
