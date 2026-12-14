// ノートのリンクの開き方: ふつうのクリックはカーソルを置き（音声の時刻のリンクだけは押すとすぐ再生のバーで鳴らし、ポップオーバーを出さない）、カーソルがリンクの中にあって何も選んでいない間、
// リンクの下にポップオーバー（行き先・開く・コピー）を出す。⌘ を押しながらのクリックはすぐ開く（⌘ を押している間はリンクの上で指の形）。
// 外のサイトへのリンクの右クリックはリンクのメニュー。行き先ごとの開き方は開いたノートの画面（NoteView）が決める（noteLinkOpenerFacet）。# の行き先はこのノートの見出しへ移る
import { syntaxTree } from "@codemirror/language";
import { Facet, Prec, StateField, type EditorState } from "@codemirror/state";
import { EditorView, showTooltip, type Tooltip } from "@codemirror/view";
import type { JSX } from "react";
import { CopyButton } from "@/foundation/ui/kit/CopyButton";
import { editorFocus, editorFocusOf } from "./editorFocus";
import { footnoteAt, footnotes } from "./footnotes";
import { linkAt, type NoteLinkAt } from "./noteLinks";
import { headingPosition, noteLinkTarget } from "./noteLinkTarget";
import { docText } from "./noteDoc";
import { mountInEditor, unmountFromEditor } from "./widgetPortals";

/** リンクの行き先の説明と開き方（開いたノートの画面が渡す） */
export interface NoteLinkOpener {
  /** ポップオーバーに出す行き先（label）と、開けない理由（開けるなら null） */
  describe(href: string): { label: string; problem: string | null };
  /** 開く（invert: 設定と反対の開き先。⌘ を押しながらポップオーバーの「開く」を押したとき） */
  open(href: string, text: string, invert: boolean): void;
  /** 右クリック（外のサイトならリンクのメニューを出して true。ほかは false で、ノートの右クリックのメニューに任せる） */
  menu(href: string, text: string, e: MouseEvent): boolean;
  /** 押すとすぐ鳴らすリンク（音声のファイルの #t= 付き）か */
  plays(href: string): boolean;
  /** 鳴らす（plays のリンクだけ） */
  play(href: string): void;
}

export const noteLinkOpenerFacet = Facet.define<NoteLinkOpener, NoteLinkOpener | null>({ combine: (values) => values[0] ?? null });

/** このノートの見出しへ移る（なければ false） */
function jumpToHeading(view: EditorView, id: string): boolean {
  const target = headingPosition(syntaxTree(view.state), docText(view.state), id);
  if (target === null) return false;
  view.dispatch({ selection: { anchor: target }, effects: EditorView.scrollIntoView(target, { y: "start" }) });
  view.focus();
  return true;
}

/** リンクを開く（# はこのノートの見出し、ほかは開いたノートの画面に任せる） */
export function openNoteLink(view: EditorView, href: string, text: string, invert: boolean) {
  // # の行き先は符号化を戻した見出しの名前で探す（このノートの中なので、ノートのパスは要らない）
  const target = noteLinkTarget(href, "");
  if (target.kind === "heading" && jumpToHeading(view, target.id)) return;
  view.state.facet(noteLinkOpenerFacet)?.open(href, text, invert);
}

/** ポップオーバーの中身（行き先・開く・コピー。開けないときは理由とコピーだけ） */
function LinkPopover({ view, link, opener }: { view: EditorView; link: NoteLinkAt; opener: NoteLinkOpener }) {
  const { label, problem } = opener.describe(link.href);
  return (
    <div className="note-link-popover">
      <span className="note-link-popover-target" data-problem={problem ? "" : undefined}>
        {problem ?? label}
      </span>
      {!problem && (
        <button type="button" className="note-link-popover-open" onMouseDown={(e) => e.preventDefault()} onClick={(e) => openNoteLink(view, link.href, link.text, e.metaKey)}>
          開く
        </button>
      )}
      <CopyButton text={link.href} label="リンクをコピー" size="xs" />
    </div>
  );
}

/** 脚注のポップオーバー（注の文と「注へ移る」） */
function FootnotePopover({ view, number, text, defFrom }: { view: EditorView; number: number; text: string; defFrom: number }) {
  const jump = () => {
    view.dispatch({ selection: { anchor: defFrom }, effects: EditorView.scrollIntoView(defFrom, { y: "center" }) });
    view.focus();
  };
  return (
    <div className="note-link-popover">
      <span className="note-link-popover-target">
        注 {number}: {text}
      </span>
      <button type="button" className="note-link-popover-open" onMouseDown={(e) => e.preventDefault()} onClick={jump}>
        注へ移る
      </button>
    </div>
  );
}

/** ポップオーバーを、portals で描く部品から作る */
function popoverWith(pos: number, render: (view: EditorView) => JSX.Element | null): Tooltip {
  return {
    pos,
    above: false,
    arrow: false,
    create(view) {
      const dom = document.createElement("div");
      const node = render(view);
      if (node) mountInEditor(view, dom, node);
      return { dom, destroy: () => unmountFromEditor(dom) };
    },
  };
}

function popoverOf(state: EditorState): Tooltip | null {
  const sel = state.selection.main;
  if (!sel.empty || !editorFocusOf(state).inside) return null;
  const tree = syntaxTree(state);
  const text = docText(state);
  const link = linkAt(tree, text, sel.head);
  // 音声の時刻のリンクは押すと鳴らすので、行き先の小さな画面を出さない
  if (link && state.facet(noteLinkOpenerFacet)?.plays(link.href)) return null;
  if (!link) {
    const note = footnoteAt(footnotes(tree, text), sel.head);
    return note && popoverWith(note.ref.from, (view) => <FootnotePopover view={view} number={note.ref.number} text={note.def.text} defFrom={note.def.from} />);
  }
  return popoverWith(link.from, (view) => {
    const opener = view.state.facet(noteLinkOpenerFacet);
    return opener && <LinkPopover view={view} link={link} opener={opener} />;
  });
}

const samePopover = (a: Tooltip | null, b: Tooltip | null) => a === b || (!!a && !!b && a.pos === b.pos);

const linkPopoverField = StateField.define<Tooltip | null>({
  create: popoverOf,
  update(value, tr) {
    // 書いた・選んだ範囲が動いた・ピントが変わった・読み取りの木が育ったときだけ見直す
    const refocused = editorFocusOf(tr.startState).inside !== editorFocusOf(tr.state).inside;
    if (!tr.docChanged && !tr.selection && !refocused && syntaxTree(tr.startState) === syntaxTree(tr.state)) return value;
    const next = popoverOf(tr.state);
    // 同じリンクのまま（中で動いた・書いた）でも、行き先が変わりうるので作り直す。動かないときは同じ物
    return !tr.docChanged && samePopover(next, value) ? value : next;
  },
  provide: (field) => showTooltip.from(field),
});

/** リンクの上の右クリックは、外のサイトならリンクのメニュー（ノートの右クリックのメニューより先に受ける） */
const linkMenu = Prec.high(
  EditorView.domEventHandlers({
    contextmenu(e, view) {
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      const link = pos === null ? null : linkAt(syntaxTree(view.state), docText(view.state), pos);
      return !!link && (view.state.facet(noteLinkOpenerFacet)?.menu(link.href, link.text, e) ?? false);
    },
  }),
);

/**
 * ⌘ を押しながらのクリックですぐ開く。⌘ を押している間は、リンクの上で指の形にする。
 * ノートではふつうのクリックがカーソルを置く操作なので、⌘ ＋クリックが「開く」そのものになる。そのため開き先は入れ替えず、いつもの開き先で開く
 * （ほかの画面の ⌘ は「反対側で開く」。ノートで反対側に開くのは、ポップオーバーの「開く」を ⌘ を押しながら押したとき）
 */
const metaClick = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0) return false;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    const link = pos === null ? null : linkAt(syntaxTree(view.state), docText(view.state), pos);
    if (!link) return false;
    const opener = view.state.facet(noteLinkOpenerFacet);
    // 音声の時刻のリンクは、ふつうのクリックですぐ鳴らす（カーソルを置かない。⌘ ＋クリックはいままでどおり開く）
    if (!e.metaKey && opener?.plays(link.href)) {
      e.preventDefault();
      opener.play(link.href);
      return true;
    }
    if (!e.metaKey) return false;
    e.preventDefault();
    // invert: false（上のとおり、ノートの ⌘ ＋クリックは開き先を入れ替えない）
    openNoteLink(view, link.href, link.text, false);
    return true;
  },
  mousemove(e, view) {
    view.dom.classList.toggle("note-meta-held", e.metaKey);
    return false;
  },
  keydown(e, view) {
    if (e.key === "Meta") view.dom.classList.add("note-meta-held");
    return false;
  },
  keyup(e, view) {
    if (e.key === "Meta") view.dom.classList.remove("note-meta-held");
    return false;
  },
});

/** リンクのポップオーバーと ⌘ ＋クリック・右クリック（Markdown 表示のときだけ入れる） */
export const linkPopover = [editorFocus, linkPopoverField, metaClick, linkMenu];
