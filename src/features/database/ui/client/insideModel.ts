// 全 DB の右の DB クライアント（左の欄は全 DB の左で選んだ接続の中身だけ）の判定（純粋）

/**
 * タブを押したときに、全 DB の左の選択を移す先の接続（全 DB でない・押したタブが分からない・選んでいる接続のタブなら null）。
 * タブの接続がもうなくても移す（右の左の欄は「この接続はもうありません」を出す。タブは消さない = 開いていた作業・保存していない変更を残す）
 */
export function insideAfterTab(insideId: number | null, tab: { connection_id: number } | undefined): number | null {
  if (insideId === null || !tab || tab.connection_id === insideId) return null;
  return tab.connection_id;
}

/**
 * 表のタブが替わったとき（押す・矢印キー・閉じて隣へ移る・タブを開くなど）に、全 DB の左の選択を移す先の接続。
 * 表のタブが替わっていなければ null: 左で接続を選び直しても表のタブは替わらないので、表に残った前の接続のタブで選択を引き戻さない
 * （before は前に表に出ていたタブのキー。タブがなくなったら after は null）
 */
export function insideAfterShown(insideId: number | null, before: string | null, after: { key: string; connection_id: number } | null): number | null {
  if (after === null || after.key === before) return null;
  return insideAfterTab(insideId, after);
}
