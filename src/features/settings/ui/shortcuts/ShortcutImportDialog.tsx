// ショートカットを読み込む前の確かめ: 変わるキー（いまのキー → 読み込んだあとのキー）と、読み込めない行（理由つき。飛ばす）を並べ、置き換えるかを聞く。
// 最初はキャンセルにピントを置く（Enter で誤って置き換えない。確かめのダイアログ ask と同じ）
import "./ShortcutImportDialog.css";
import { useEffect, useRef } from "react";
import { EVERYWHERE, keyChipsOf, whereOf, type KeyCombo, type KeyEntry } from "@/foundation/ui/commands";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { openDialog } from "@/foundation/ui/kit/openDialog";
import { Tag } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";
import { isDefaultAfter, type ImportPlan } from "./shortcutFileModel";

/** 読み込む前の確かめを開く（置き換えるなら true、やめたら false） */
export const askShortcutImport = (fileName: string, plan: ImportPlan) =>
  new Promise<boolean>((resolve) => openDialog((close) => <ShortcutImportDialog fileName={fileName} plan={plan} onDone={(ok) => (resolve(ok), close())} />));

function ShortcutImportDialog({ fileName, plan, onDone }: { fileName: string; plan: ImportPlan; onDone: (ok: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  // 決めたあとの閉じる知らせ（Esc と同じ）では、もう答えない
  const done = useRef(false);
  const finish = (ok: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(ok);
  };
  useEffect(() => cancelRef.current?.focus(), []);
  const count = plan.changes.length;

  const actions = (
    <DialogActions cancelRef={cancelRef} cancelLabel={count > 0 ? "キャンセル" : "閉じる"} onCancel={() => finish(false)}>
      <button type="button" className="btn btn-primary" disabled={count === 0} onClick={() => finish(true)}>
        {count > 0 ? `${count} 件のキーを置き換える` : "置き換える"}
      </button>
    </DialogActions>
  );

  return (
    <Dialog title="ショートカットを読み込む" size={560} closeOnBackdrop={false} onClose={() => finish(false)} actions={actions}>
      <p className="app-dialog-message">「{fileName}」のキーで、いま変えているキーを置き換えます。ファイルにない操作は既定のキーに戻ります。</p>
      <section className="shortcut-import-group">
        <h3 className="shortcut-import-title">変わるキー（{count} 件）</h3>
        {count === 0 ? (
          <p className="shortcut-import-help">いまのキーと同じなので、変わるキーはありません。</p>
        ) : (
          <ul className="shortcut-import-list">
            {plan.changes.map((change) => (
              <li key={change.entry.id} className="shortcut-import-row">
                <EntryName title={change.entry.title} where={whereOf(change.entry)} />
                <span className="shortcut-import-keys">
                  <KeyChips entry={change.entry} keys={change.before} />
                  <span className="shortcut-import-arrow" aria-hidden>
                    →
                  </span>
                  <span className="shortcut-import-sr">から</span>
                  <KeyChips entry={change.entry} keys={change.after} />
                  {isDefaultAfter(change) && <span className="shortcut-import-default">（既定）</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {plan.skipped.length > 0 && (
        <section className="shortcut-import-group">
          <h3 className="shortcut-import-title">読み込めない行（{plan.skipped.length} 行。飛ばします）</h3>
          <ul className="shortcut-import-list">
            {plan.skipped.map((skip, i) => (
              <li key={i} className="shortcut-import-row skipped">
                <EntryName title={skip.label} where={skip.where} />
                <span className="shortcut-import-skip">
                  <span className="shortcut-import-skip-keys">{skip.keys}</span>
                  <span className="shortcut-import-reason">{skip.reason}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}

/** 操作の名前と効く場所のバッジ（設定の一覧の行と同じ見た目。場所が分からなければ名前だけ） */
function EntryName({ title, where }: { title: string; where: string | null }) {
  return (
    <span className="shortcut-import-name">
      <span>{title}</span>
      {where !== null && (
        <Tag look="outline" className={cx("shortcut-where", where === EVERYWHERE && "everywhere")}>
          {where}
        </Tag>
      )}
    </span>
  );
}

/** キーのチップ（設定の一覧と同じ見た目。なければ「なし」） */
function KeyChips({ entry, keys }: { entry: KeyEntry; keys: readonly KeyCombo[] }) {
  if (keys.length === 0) return <span className="shortcut-import-none">なし</span>;
  return keyChipsOf(entry, keys).map((chip) => (
    <span key={chip.label} className="tag shortcut-key" data-look="outline">
      {chip.label}
    </span>
  ));
}
