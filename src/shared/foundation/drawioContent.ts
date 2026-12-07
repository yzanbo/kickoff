// draw.io の図の中身（新しい空の図と、中身どうしの比べ方）

/** 新しい空の図（ノートの「新しく作る」の draw.io の図。draw.io が空の図を保存したときと同じ形の、縮めない XML） */
export const NEW_DRAWIO_DIAGRAM = `<mxfile>
  <diagram name="ページ1" id="page-1">
    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;

/** ページの XML（mxGraphModel）の開きタグ */
const GRAPH_MODEL_TAG = /<mxGraphModel\b([^>]*?)(\/?)>/g;
const ATTRIBUTE = /\s([\w:.-]+)="([^"]*)"/g;

/**
 * 見ていた位置だけを表す属性。dx・dy は、そのページを最後に見ていたときのスクロールの位置で、ページを切り替えたり
 * スクロールしたりすると draw.io が書き直す（図形も設定も変わらない）
 */
const VIEW_ATTRIBUTES: ReadonlySet<string> = new Set(["dx", "dy"]);

/**
 * mxGraphModel の開きタグを、見ていた位置を除いて属性を名前の順に並べた形にする（draw.io は、開いているページと
 * 開いていないページで設定の属性を違う順に書く）
 */
const canonicalModelTag = (_tag: string, attributes: string, selfClosing: string): string => {
  const kept = [...attributes.matchAll(ATTRIBUTE)].filter(([, name]) => !VIEW_ATTRIBUTES.has(name)).map(([, name, value]) => `${name}="${value}"`);
  return `<mxGraphModel ${kept.sort().join(" ")}${selfClosing}>`;
};

/**
 * 同じ図か（見ていた位置と、ページの設定の属性の並びの違いは数えない）。編集画面の書きかけの判定（useDrawioEditor）で、
 * 比べる 2 つは、どちらも draw.io が書き出した XML
 */
export function sameDrawioContent(a: string, b: string): boolean {
  return a === b || a.replace(GRAPH_MODEL_TAG, canonicalModelTag) === b.replace(GRAPH_MODEL_TAG, canonicalModelTag);
}
