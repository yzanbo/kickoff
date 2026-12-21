/** 保存失敗中は画面に文が残っているので、閉じる前に控えられるよう知らせる。 */
export function AddDraftSaveNotice() {
  return <p className="error small" role="status">書きかけを保存できませんでした。画面を閉じる前に、文をコピーしてください。</p>;
}
