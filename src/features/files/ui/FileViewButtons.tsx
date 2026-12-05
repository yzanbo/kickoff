import { CodeXml, Eye, Image, Workflow, WrapText } from "lucide-react";
import { useCommandKeys } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { PagePreviewKind } from "./filePreview";
import { filesKeys } from "./keys";

/** ファイルの見出しの「折り返す」（横幅に入らない行を次の行へ続けるか。エディタの中の折り返しを切り替えるキー filesKeys.toggleWrap と同じ。説明にそのキーを添える） */
export function WrapToggle({ wrap, onChange }: { wrap: boolean; onChange: (wrap: boolean) => void }) {
  const wrapKey = useCommandKeys(filesKeys.toggleWrap);
  return (
    <IconButton
      icon={WrapText}
      active={wrap}
      aria-pressed={wrap}
      label={wrap ? "折り返さない" : "折り返す"}
      title={wrap ? "折り返さない（横幅に入らない行は横にスクロールする）" : "折り返す（横幅に入らない行を次の行へ続ける）"}
      keys={wrapKey ?? undefined}
      onClick={() => onChange(!wrap)}
    />
  );
}

/** プレビューへ切り替えるときの説明（種類ごと） */
const PREVIEW_TITLES = {
  svg: "画像として表示します",
  drawio: "図として表示します（draw.io の図を描いた見た目。ここでは書けません）",
  markdown: "書式を付けて表示します（スクリプトは動かさず、リンクは中で開きません）",
  html: "書式を付けて表示します（スクリプトは動かさず、リンクは中で開きません）",
} as const;

/** コードの呼び名（「〜のコードを表示・編集します」） */
const CODE_NAMES = { svg: "SVG", drawio: "draw.io の図の XML", markdown: "Markdown", html: "HTML" } as const;

/** ファイルの見出しの「プレビュー / コードを表示」（SVG は画像、draw.io は図、Markdown・HTML は書式を付けた表示） */
export function PreviewToggle({ kind, showCode, onClick }: { kind: PagePreviewKind | "svg" | "drawio"; showCode: boolean; onClick: () => void }) {
  const icon = !showCode ? <CodeXml size={13} aria-hidden /> : kind === "svg" ? <Image size={13} aria-hidden /> : kind === "drawio" ? <Workflow size={13} aria-hidden /> : <Eye size={13} aria-hidden />;
  return (
    <button className="btn" data-size="sm" aria-pressed={showCode} title={showCode ? PREVIEW_TITLES[kind] : `${CODE_NAMES[kind]} のコードを表示・編集します`} onClick={onClick}>
      {icon} {showCode ? "プレビュー" : "コードを表示"}
    </button>
  );
}
