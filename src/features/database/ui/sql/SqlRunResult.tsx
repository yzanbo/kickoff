// SQL のタブの文ごとの結果（表・変えた行の数・失敗・止めた・続きがあれば「さらに読む」）
import "./SqlRunResult.css";
import { DB_SQL_MAX_ROWS, type DbQueryResult } from "@shared/database/types";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { DataGrid } from "@/features/database/ui/table/DataGrid";
import { useGridCell } from "@/features/database/ui/table/useGridCell";
import { durationLabel } from "@/features/database/ui/dbFormat";
import { runOutcome } from "./sqlResultLabels";
import type { StatementRun } from "./sqlRuns";
import { RowsExport } from "@/features/database/ui/table/RowsExport";

export function RunResult({
  run,
  evictedNote,
  env,
  canMore,
  loadingMore,
  onMore,
}: {
  run: StatementRun;
  /** 捨てた結果の代わりに出す文（sqlResultLabels.ts の evictedNote） */
  evictedNote: string;
  /** 結果の情報の行の環境の一文（sqlResultLabels.ts の envSentence） */
  env: string;
  canMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
}) {
  if (run.stopped) return <p className="db-sql-note small muted">止めました。</p>;
  if (run.skipped) {
    return (
      <div className="db-sql-error">
        <p className="db-sql-note small muted">前の文で止まったので、流していません。</p>
        <pre className="db-sql-failed-statement">{run.sql}</pre>
      </div>
    );
  }
  if (run.evicted) return <p className="db-sql-note small muted">{evictedNote}</p>;
  if (run.error) {
    return (
      <div className="db-sql-error">
        <ErrorText message={run.error} />
        <pre className="db-sql-failed-statement">{run.sql}</pre>
      </div>
    );
  }
  const r = run.result!;
  const hasRows = r.columns.length > 0;
  return (
    <div className="db-sql-result">
      {hasRows ? (
        <ResultGrid result={r} />
      ) : (
        <p className="db-sql-note small">{r.affected != null ? `${r.affected.toLocaleString()} 行を変えました。` : "流しました。"}</p>
      )}
      <div className="db-table-foot small muted">
        {hasRows && <span>{r.rows.length.toLocaleString()} 行</span>}
        {r.truncated && <span className="db-sql-truncated">続きがあります</span>}
        {r.truncated && canMore && (
          <button type="button" className="btn" data-size="sm" disabled={loadingMore} onClick={onMore}>
            {loadingMore ? "読み込み中…" : `さらに ${DB_SQL_MAX_ROWS.toLocaleString()} 行読む`}
          </button>
        )}
        <ErrorText message={run.moreError} />
        <span>{durationLabel(r.duration_ms)}</span>
        <span className="db-sql-env-note">{env}</span>
        {hasRows && r.rows.length > 0 && <ResultExport result={r} />}
      </div>
    </div>
  );
}

/** 結果の表（選んだセルは、この表を出している間だけ持つ） */
function ResultGrid({ result }: { result: DbQueryResult }) {
  const cell = useGridCell(result.columns, result.rows.length);
  return <DataGrid columns={result.columns} rows={result.rows} cell={cell} />;
}

/**
 * 結果の情報の行の「書き出す」と「コピー」。読み込んだ行だけで、長い値は頭だけ
 * （SQL の結果は行を指すキーが分からないので、テーブルのタブのように残りを読み直せない）
 */
function ResultExport({ result }: { result: DbQueryResult }) {
  return (
    <span className="db-sql-result-tools">
      <RowsExport fileName="sql-result" count={result.rows.length} read={async () => result} />
    </span>
  );
}

/** 結果の「メッセージ」のタブ: 流した文ごとの結果を 1 行ずつ（番号・文の頭・結果と時間。失敗は失敗の文も）。押すとその文の結果のタブ */
export function RunMessages({ runs, onPick }: { runs: StatementRun[]; onPick: (index: number) => void }) {
  return (
    <ol className="db-sql-messages small">
      {runs.map((r, i) => (
        <li key={i} className={r.error ? "failed" : r.skipped ? "skipped" : undefined}>
          <button type="button" className="link-button" onClick={() => onPick(i)}>
            結果 {i + 1}
          </button>
          <code className="db-sql-message-sql">{r.sql.replace(/\s+/g, " ").slice(0, 120)}</code>
          <span className="muted">{runOutcome(r)}</span>
          {r.error && <span className="db-sql-message-error">{r.error}</span>}
        </li>
      ))}
    </ol>
  );
}
