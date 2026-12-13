import "./DiagnosticsSettings.css";
import { Activity, FolderOpen } from "lucide-react";
import { useQuery } from "@/foundation/ui/query";
import { DiagnosticsPath } from "@/features/diagnostics/ui/DiagnosticsPath";
import { overviewLines } from "@/features/diagnostics/ui/overviewLines";
import { Field } from "@/foundation/ui/kit/Field";
import { diagnosticsNative } from "@/features/diagnostics/ui/native";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { SettingsMark } from "@/features/settings/ui";
import { ALWAYS_RECORDED_ITEM_NAME, DIAGNOSTICS_SAVE_DIR_ITEM_NAME, RECENT_RECORDS_ITEM_NAME, RECORD_PERFORMANCE_ITEM_NAME } from "@shared/diagnostics/settingsNames";

/**
 * 診断: 重いときに、再起動せずその場で性能の記録を取る（10 秒）。押すと設定を閉じ、記録の間も操作を続けられる
 * （様子は画面の右下の DiagnosticsIndicator に出る）。アプリのメニューの「ヘルプ → 性能の記録を取る」と同じ
 */
export function DiagnosticsSettings({ onClose }: { onClose?: () => void }) {
  const available = inDesktopApp();
  // 保存先と最近の記録（新しい順）。デスクトップアプリでだけ取れる
  const folders = useQuery("DiagnosticsSettings.folders", diagnosticsNative.folders);
  // いつも取っている記録のまとめ（最近 24 時間の詰まり・最後の起動の時刻）
  const overview = useQuery("DiagnosticsSettings.overview", diagnosticsNative.overview);
  return (
    <section className="section">
      <h2>診断</h2>
      <div className="form">
        <p className="muted small">
          Kickoff が重いと感じたら、再起動する前に記録を取ってください。10 秒の間に、画面の要素の数・メモリ・文字入力などの操作が画面に出るまでの時間・どの処理に時間を使ったか（画面とメインプロセスの CPU プロファイル）・DB の大きさを集めて保存します。保存したフォルダの場所をコピーしてチャットに貼ると、原因を調べられます。
        </p>
        <p className="muted small">メニューの「ヘルプ → 性能の記録を取る」からも始められます。記録の間は、重いと感じる操作をそのまま続けてください。</p>
        <SettingsMark id={RECORD_PERFORMANCE_ITEM_NAME.id}>
          <div>
            <button
              type="button"
              className="btn"
              disabled={!available}
              onClick={() => {
                onClose?.();
                diagnosticsNative.start();
              }}
            >
              <Activity size={14} aria-hidden />
              {RECORD_PERFORMANCE_ITEM_NAME.label}
            </button>
            {!available && <p className="muted small">デスクトップアプリでだけ使えます</p>}
          </div>
        </SettingsMark>
        {overview.data && (
          <SettingsMark id={ALWAYS_RECORDED_ITEM_NAME.id}>
            <Field
              as="div"
              label={ALWAYS_RECORDED_ITEM_NAME.label}
              help="500ms を超えて止まった処理（詰まり）と起動の時刻を、記録の場所の stalls.jsonl・boot.jsonl に残しています（エージェントも読める場所です）。"
            >
              <ul className="diagnostics-overview">
                {overviewLines(overview.data).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <div>
                <button type="button" className="btn" onClick={diagnosticsNative.openLogs}>
                  <FolderOpen size={14} aria-hidden />
                  記録の場所を開く
                </button>
              </div>
            </Field>
          </SettingsMark>
        )}
        {folders.data && (
          <SettingsMark id={DIAGNOSTICS_SAVE_DIR_ITEM_NAME.id}>
            <Field
              as="div"
              label={DIAGNOSTICS_SAVE_DIR_ITEM_NAME.label}
              help="記録ごとに、日時の名前のフォルダ（summary.json と、Chrome の開発者ツールで開ける profile.cpuprofile（画面）・main.cpuprofile（メインプロセス））を作ります。"
            >
              <DiagnosticsPath dir={folders.data.root} onOpen={diagnosticsNative.openRoot} />
            </Field>
          </SettingsMark>
        )}
        {folders.data && folders.data.records.length > 0 && (
          <SettingsMark id={RECENT_RECORDS_ITEM_NAME.id}>
            <Field as="div" label={RECENT_RECORDS_ITEM_NAME.label}>
              {folders.data.records.map((dir) => (
                <DiagnosticsPath key={dir} dir={dir} />
              ))}
            </Field>
          </SettingsMark>
        )}
      </div>
    </section>
  );
}
