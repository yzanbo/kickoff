/**
 * PDF のファイル（Chromium の組み込みの PDF ビューアー。ページ送り・検索・拡大・印刷はビューアーが持つ。ウィンドウの webPreferences の plugins が要る（createAppWindow））。
 * sandbox 属性は付けない: 砂場の枠の中では Chromium がプラグインを動かさず、PDF を描かない。中は PDF のビューアーだけ
 * （コアは種類を拡張子で決めて nosniff を付けるので、.pdf の名前の HTML がこの画面と同じ出どころのページとして開かれることはない。fileStream.ts）。
 * 読み直す（版が変わった）ときは枠ごと作り直す: アプリの出どころのページを一度読んだ枠は、ウィンドウの守り（guardAppNavigation）がどこへも移らせないため
 */
export default function NotePdfView({ url, name }: { url: string; name: string }) {
  return <iframe key={url} className="note-pdf" src={url} title={name} />;
}
