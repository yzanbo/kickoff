import { ArrowDown, ArrowUp, ExternalLink, Save } from "lucide-react";
import type { RefObject } from "react";
import { useCommandKeyProps } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { documentKeys } from "@/foundation/ui/kit/keys";
import { DiffLayoutToggle } from "@/foundation/ui/diff/DiffLayoutToggle";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";
import { DrawioEditToggle } from "@/foundation/ui/kit/drawio/DrawioEditToggle";
import { useOverflowLevel } from "@/foundation/ui/hooks/useOverflowCompact";
import { FileHeaderMore } from "./FileHeaderMore";
import { PreviewToggle, WrapToggle } from "./FileViewButtons";
import type { PreviewMode } from "./usePreviewMode";

export interface FileHeaderProps {
  path: string;
  /** VS Code で開くときの絶対パス */
  absolutePath: string;
  line?: number;
  /** 様子の欄（保存しました・失敗の理由・● 未保存・行と変更の有無） */
  state: { text: string; error: boolean; unsaved: boolean; title?: string };
  /** 折り返しの切り替えを出すか（コード・読むだけの表を出しているとき） */
  wrap: { shown: boolean; on: boolean; set: (wrap: boolean) => void };
  preview: PreviewMode;
  /** draw.io の図の「図を編集」（図をプレビューしていて書けるときだけ。null なら出さない） */
  drawioEdit: { editing: boolean; set: (editing: boolean) => void } | null;
  /** プレビューとコードを切り替える */
  onTogglePreview: () => void;
  /** 差分を見ながら編集しているときの前・次の変更へ（していなければ null） */
  goToDiff: RefObject<((target: "next" | "previous") => void) | null> | null;
  /** 保存（編集できるときだけ。null なら出さない） */
  save: { dirty: boolean; busy: boolean; run: () => void } | null;
}

/** 見出しが 1 行に入らないときの詰め方（段の順。段は重ねて付ける。CSS の .diff-head の fit-… と同じ順） */
const FIT_STEPS = ["fit-icons", "fit-more", "fit-all"] as const;

/** 詰めても残すパスの幅（px。これより短いパスはそのままの幅） */
const PATH_MIN = 64;

/** 中身の幅に足すゆとり（px。useOverflowCompact の既定と同じ） */
const SLACK = 16;

/**
 * 見出しが 1 行に入る幅（px）。パスは省略して縮むので、まるごとの幅でなく PATH_MIN までで数え、ほかの中身の幅・間・余白と足す
 * （パスのまるごとの幅で見ると、長いパスのファイルは広い欄でも詰めてしまうため）。間を空ける .spacer は余った幅まで伸びているので数えない
 */
function neededWidth(el: HTMLElement): number {
  const style = getComputedStyle(el);
  const gap = parseFloat(style.columnGap) || 0;
  const kids = [...el.children].filter((kid) => kid.getClientRects().length > 0);
  let width = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + gap * Math.max(0, kids.length - 1);
  for (const kid of kids) {
    if (kid.classList.contains("spacer")) continue;
    width += kid.classList.contains("diff-path") ? Math.min(kid.scrollWidth, PATH_MIN) : Math.max(kid.scrollWidth, kid.getBoundingClientRect().width);
  }
  return width + SLACK;
}

/**
 * ファイルの中身（FileView）の見出し: パス・様子・VS Code で開く・折り返し・プレビューの切り替え・draw.io の図の編集・差分の前後・保存。
 * 狭い欄で 1 行に入らないときは、段ごとに詰める（useOverflowLevel。実際に入るかを測り、決め打ちの幅では切り替えない）:
 * ボタンをアイコンだけに → VS Code・折り返し・差分の前後と表示のしかたを「…」のメニューへ → 残りの操作もすべて「…」へ。
 * どの段でも、隠した操作は「…」から押せる
 */
export function FileHeader(props: FileHeaderProps) {
  const { path, absolutePath, line, state, wrap, preview, drawioEdit, onTogglePreview, goToDiff, save } = props;
  // 保存のボタンの説明と読み上げに添える保存のキー（なければ添えない）
  const saveKeyProps = useCommandKeyProps(documentKeys.save, { disabled: !save || !save.dirty || save.busy });
  // 出すボタンや文言が変わったら（ふつうの表示の幅が変わる）測り直す
  const contentKey = [path, state.text, wrap.shown, preview.kind, preview.showCode, drawioEdit !== null, goToDiff !== null, save !== null, save?.busy].join("|");
  const fit = useOverflowLevel<HTMLElement>(FIT_STEPS.length, contentKey, { measure: neededWidth });
  const { ref } = fit;
  // 2 段目から「…」に移す操作（VS Code・折り返し・差分）、3 段目からは残りの操作（プレビュー・図の編集・保存）も
  const moreSecondary = fit.level >= 2;
  const moreAll = fit.level >= 3;
  return (
    <header ref={ref} className={cx("diff-head bar", ...FIT_STEPS.map((step, i) => fit.level > i && step))}>
      <span className="diff-path" title={path}>
        {path}
      </span>
      <span className={cx("diff-state", state.error && "error", state.unsaved && "unsaved")} title={state.title}>
        {state.text}
      </span>
      <span className="spacer" />
      {!moreSecondary && canOpenExternal() && (
        <button className="btn" data-size="sm" aria-label="VS Code で開く" title="VS Code でこのファイルを開く" onClick={() => void openExternal({ kind: "vscode", path: absolutePath, line })}>
          <ExternalLink size={13} aria-hidden /> <span className="btn-label">VS Code で開く</span>
        </button>
      )}
      {!moreSecondary && wrap.shown && <WrapToggle wrap={wrap.on} onChange={wrap.set} />}
      {!moreAll && preview.kind !== null && preview.kind !== "raster" && <PreviewToggle kind={preview.kind} showCode={preview.showCode} onClick={onTogglePreview} />}
      {!moreAll && drawioEdit && <DrawioEditToggle editing={drawioEdit.editing} onChange={drawioEdit.set} />}
      {!moreSecondary && goToDiff && (
        <>
          <IconButton icon={ArrowUp} iconSize={14} label="前の変更へ" onClick={() => goToDiff.current?.("previous")} />
          <IconButton icon={ArrowDown} iconSize={14} label="次の変更へ" onClick={() => goToDiff.current?.("next")} />
          <DiffLayoutToggle />
        </>
      )}
      {!moreAll && save && (
        <button className="btn btn-primary" data-size="sm" aria-label={save.busy ? "保存中…" : "保存"} disabled={!save.dirty || save.busy} {...saveKeyProps} onClick={save.run}>
          <Save size={13} aria-hidden /> <span className="btn-label">{save.busy ? "保存中…" : "保存"}</span>
        </button>
      )}
      {moreSecondary && <FileHeaderMore {...props} all={moreAll} />}
    </header>
  );
}
