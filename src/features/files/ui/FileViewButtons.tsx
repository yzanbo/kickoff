import { CodeXml, Eye, Image, Workflow, WrapText, type LucideIcon } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { PagePreviewKind } from "./filePreview";
import { filesKeys } from "./keys";

/** ファイルの見出しの「折り返す」（横幅に入らない行を次の行へ続けるか。エディタの中の折り返しを切り替えるキー filesKeys.toggleWrap と同じ。説明にそのキーを添える） */
export function WrapToggle({ wrap, onChange }: { wrap: boolean; onChange: (wrap: boolean) => void }) {
  return (
    <IconButton
      icon={WrapText}
      active={wrap}
      aria-pressed={wrap}
      label={wrap ? "折り返さない" : "折り返す"}
      title={wrap ? "折り返さない（横幅に入らない行は横にスクロールする）" : "折り返す（横幅に入らない行を次の行へ続ける）"}
      command={filesKeys.toggleWrap}
      onClick={() => onChange(!wrap)}
    />
  );
}

/** プレビューへ切り替えるときの説明（種類ごと） */
const PREVIEW_TITLES = {
  svg: "画像として表示します",
  drawio: "図として表示します（見るだけ。見出しの「図を編集」で draw.io の編集画面にして直せます）",
  markdown: "書式を付けて表示します（スクリプトは動かさず、リンクは中で開きません）",
  html: "書式を付けて表示します（スクリプトは動かさず、リンクは中で開きません）",
} as const;

/** コードの呼び名（「〜のコードを表示・編集します」） */
const CODE_NAMES = { svg: "SVG", drawio: "draw.io の図の XML", markdown: "Markdown", html: "HTML" } as const;

/** 「プレビュー / コードを表示」の名前・アイコン・説明（見出しのボタンと、狭いときの「…」のメニューで同じ。showCode = いまコードを出している） */
export function previewToggleParts(kind: PagePreviewKind | "svg" | "drawio", showCode: boolean): { label: string; icon: LucideIcon; title: string } {
  if (!showCode) return { label: "コードを表示", icon: CodeXml, title: `${CODE_NAMES[kind]} のコードを表示・編集します` };
  return { label: "プレビュー", icon: kind === "svg" ? Image : kind === "drawio" ? Workflow : Eye, title: PREVIEW_TITLES[kind] };
}

/** ファイルの見出しの「プレビュー / コードを表示」（SVG は画像、draw.io は図、Markdown・HTML は書式を付けた表示。狭いときは見出しがアイコンだけにする） */
export function PreviewToggle({ kind, showCode, onClick }: { kind: PagePreviewKind | "svg" | "drawio"; showCode: boolean; onClick: () => void }) {
  const { label, icon: Icon, title } = previewToggleParts(kind, showCode);
  return (
    <button className="btn" data-size="sm" aria-pressed={showCode} aria-label={label} title={title} onClick={onClick}>
      <Icon size={13} aria-hidden /> <span className="btn-label">{label}</span>
    </button>
  );
}
