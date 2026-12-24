import { useState, type DragEvent, type PointerEvent } from "react";
import { dropZoneAt, insertSlotAt, splitOfZone, type DropZone, type InsertSlot } from "@/features/panel/ui/layout/paneGeometry";
import type { StripOrder, TabPlace } from "@/features/panel/ui/surface";
import type { PanelController } from "@/features/panel/ui/usePanel";
import { startDragGhost, whenDragEnds } from "@/foundation/ui/kit/dragGhost";
import { panelStateOf } from "@/features/panel/ui/state/panelStore";
import { canPopOut, popOutTab } from "@/features/panel/ui/tabs/popOutTab";
import { kindOf } from "@/features/panel/ui/state/panelStore";
import { openTab } from "@/features/panel/ui/state/actions";
import { endExternalTabDrag, EXTERNAL_TAB_MIME, useExternalTabDrag } from "@/features/panel/ui/layout/externalTabDrag";
import { endedOutsideWindow } from "@/features/panel/ui/layout/tabDragOut";
import { discardTabThumbnail, prepareTabThumbnail, tabThumbnailOf } from "@/features/panel/ui/layout/tabThumbnail";
import { movingMimeFor, parseMovingTab, takeMovingTab, useMovedOutTabs, writeMovingTab } from "./tabTransfer";

/** 右のパネルのタブをドラッグするときの dataTransfer の型（ファイルのドロップ（チャット欄への添付）と取り違えないよう独自の型にする） */
const TAB_MIME = "application/x-kickoff-panel-tab";

/** ドラッグを始めたとき、タブの中でつかんだ位置（左上から。ウィンドウの外で離したら、新しいウィンドウのタブがぴったり重なるように置く） */
let grab = { x: 0, y: 0 };

/** 見た目の並びがペインの並びのままの欄: 落とした位置へ移す */
const inPaneOrder = (_key: string, slot: InsertSlot): TabPlace => slot.index;

/** まとまりの枠に付ける属性（key はまとまりのキー）。タブの列（slotAt）が、どの枠の上にいるかを読む */
export const tabGroupAttrs = (key: string) => ({ "data-tab-group": key });

/** 要素の入っている、まとまりの枠（枠の外なら null） */
const groupFrameOf = (el: Element): HTMLElement | null => el.closest<HTMLElement>("[data-tab-group]");

/** どのペインのタブの列の、どこに落とすか */
type PaneInsert = { paneId: string } & InsertSlot;

/** 落とす位置が同じか（ドラッグで動くたびに描き直さないように。hook の外に置く: `?.` を || でつなぐ式が hook の中にあると、React Compiler が hook ごと最適化から外す） */
const sameInsert = (a: PaneInsert | null, b: PaneInsert | null): boolean => a?.paneId === b?.paneId && a?.index === b?.index && a?.after === b?.after;

/** タブの列の上のカーソルの、落とす位置（見た目の並び）と、カーソルのあるまとまりの枠のキー（枠の外なら null） */
function slotAt(e: DragEvent<HTMLElement>): { slot: InsertSlot; group: string | null } {
  // まとまりに分けて並べているときは、タブの入った枠も渡し、境目で前のまとまりの最後に入れられるようにする
  const frames: Element[] = [];
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>(".panel-tab")].map((el) => {
    const r = el.getBoundingClientRect();
    const frame = groupFrameOf(el);
    if (frame && !frames.includes(frame)) frames.push(frame);
    return { left: r.left, width: r.width, group: frame ? frames.indexOf(frame) : -1, groupLeft: frame ? frame.getBoundingClientRect().left : r.left };
  });
  const under = e.target instanceof Element ? groupFrameOf(e.target) : null;
  return { slot: insertSlotAt(e.clientX, tabs), group: under?.dataset.tabGroup ?? null };
}

/**
 * 右のパネルのタブのドラッグ（HTML5）。ほかのペインのタブの列に落とすとそのペインへ移し（同じペインなら並べ替え）、
 * ペインの中身の端に落とすとその側に分けて置き、真ん中ならそのペインへ移す。
 * ドラッグ中だけ中身の上に透明の覆い（cover）を置き、webview やターミナルの上でも落とす場所を出す。
 * パネルの外からタブにして落とすもの（externalTabDrag。ファイルの画面の木の行）も同じ形で受け、落としたらタブを開いてから移す・分ける。
 * ウィンドウの外で離したら、そのタブを別ウィンドウで開き、離した所に置く（別ウィンドウで開けるタブだけ。tabDragOut.ts）。
 * 別ウィンドウで開けるタブは、ドラッグの絵をタブの中身の小さなサムネイルにする（ウィンドウの外でも見える OS のドラッグの絵。tabThumbnail.ts）。
 * ブラウザ・チャットのタブは、ほかのウィンドウの同じ種類を出す欄のタブの列に落としても移る（ツールパネル ⇔ ブラウザの別ウィンドウ・チャットのパネル ⇔ チャットの別ウィンドウ。tabTransfer.ts）
 */
export function useTabDrag(panel: PanelController) {
  // ドラッグ中のタブ（このパネルのタブだけを受け付ける）
  const [own, setDragging] = useState<string | null>(null);
  // 外からドラッグしているタブ（この欄に落とせるものだけ）
  const external = useExternalTabDrag(panel.key);
  const dragging = own ?? external?.key ?? null;
  // タブの列に落とす位置（何番目の前か。まとまりの境目では、印を前のまとまりの最後に付けるか）と、中身の上の落とす場所
  const [insert, setInsert] = useState<PaneInsert | null>(null);
  const [zone, setZone] = useState<{ paneId: string; zone: DropZone } | null>(null);

  const reset = () => {
    setDragging(null);
    setInsert(null);
    setZone(null);
    endExternalTabDrag();
  };
  // ほかのウィンドウへドラッグで移したタブを閉じる
  useMovedOutTabs(panel.key);
  const accepts = (e: DragEvent) => dragging !== null && (e.dataTransfer.types.includes(TAB_MIME) || e.dataTransfer.types.includes(EXTERNAL_TAB_MIME));
  /** ほかのウィンドウ（同じウィンドウのほかの欄も）からドラッグしてきたタブの型（その種類を出す欄のタブの列だけで受ける。受けなければ null） */
  const movingMime = (e: DragEvent) => (dragging === null ? movingMimeFor(e.dataTransfer.types, (kind) => panel.kinds.has(kind), panel.key) : null);
  /** 落としたタブのキー（外から来たものは、ここでタブを開く） */
  const dropped = () => {
    if (!own && external) openTab(panel.key, external);
    return dragging;
  };
  /** 要素の外へ出たときだけ（中の子へ移ったときは除く） */
  const leaving = (e: DragEvent<HTMLElement>) => !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget));

  return {
    dragging,
    /** タブの列に落とす位置の印（index 番目のタブの前。最後なら最後のタブの後ろ。after なら前のタブの後ろ） */
    insertAt: (paneId: string): InsertSlot | null => (insert?.paneId === paneId ? { index: insert.index, after: insert.after } : null),
    /** 中身の上の落とす場所の印 */
    zoneOf: (paneId: string) => (zone?.paneId === paneId ? zone.zone : null),
    /** タブ（PanelTab の root）に付ける */
    tabProps: (key: string) => ({
      draggable: true,
      // 別ウィンドウで開けるタブは、押した時点でドラッグのサムネイルを用意する（OS のドラッグの絵は dragstart で決まるので、中身はその前に撮る）
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        const tab = panelStateOf(panel.key).tabs.find((t) => t.key === key);
        if (tab && canPopOut(tab, panel.key)) prepareTabThumbnail(key, kindOf(tab).label(tab));
      },
      onPointerUp: () => discardTabThumbnail(),
      onDragStart: (e: DragEvent<HTMLElement>) => {
        e.dataTransfer.setData(TAB_MIME, key);
        e.dataTransfer.effectAllowed = "move";
        const rect = e.currentTarget.getBoundingClientRect();
        grab = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const tab = panelStateOf(panel.key).tabs.find((t) => t.key === key);
        if (tab) writeMovingTab(e.dataTransfer, panel.key, tab);
        const done = (end: globalThis.DragEvent) => {
          // dragstart の次の回に出す覆いより後に片付ける
          setTimeout(reset, 0);
          discardTabThumbnail();
          // ウィンドウの外で離した: 別ウィンドウで開く（開けないタブは何もしない）。新しいウィンドウの最初のタブが、離したときのタブの位置にぴったり重なるように置く
          const at = { clientX: end.clientX, clientY: end.clientY, dropEffect: end.dataTransfer?.dropEffect ?? "none" };
          if (endedOutsideWindow(at, { width: window.innerWidth, height: window.innerHeight }))
            popOutTab(panel.key, key, { x: end.screenX - grab.x, y: end.screenY - grab.y });
        };
        const thumbnail = tabThumbnailOf(key);
        if (thumbnail) {
          // タブの中身の小さなサムネイルがカーソルに付いて動く（ウィンドウの外でも）。覆いは次の回に出す
          e.dataTransfer.setDragImage(thumbnail, 24, 14);
          setTimeout(() => setDragging(key), 0);
          whenDragEnds(e, done);
          return;
        }
        // 半透明の写しがカーソルに付いて動く。dragstart の中で覆いを足すとドラッグが取り消されることがあるので、覆いは次の回に出す
        startDragGhost(e, { after: () => setDragging(key), done });
      },
    }),
    /**
     * タブの列に付ける（落とすとそのペインの、その位置へ移す）。placeOf: 落としたときの並べ方（印の位置 insertAt は見た目の並びのまま）。
     * 何も変わらない所（null）でも preventDefault はする（まとまりの枠へ落とす操作は、この枠が落とせることに乗っている）
     */
    barProps: (paneId: string, { placeOf = inPaneOrder }: Pick<StripOrder, "placeOf">) => ({
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!accepts(e) && !movingMime(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const { slot, group } = slotAt(e);
        // ほかのウィンドウ・ほかの欄から来たタブ（dragging が null）は、いつも落とした位置へ置く
        const next = dragging === null || placeOf(dragging, slot, group) !== null ? { paneId, ...slot } : null;
        if (!sameInsert(insert, next)) setInsert(next);
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (leaving(e) && insert?.paneId === paneId) setInsert(null);
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        const { slot, group } = slotAt(e);
        // ほかのウィンドウ・ほかの欄から来たタブ: ここに開き直して、落とした位置へ置く
        const mime = movingMime(e);
        if (mime) {
          const moving = parseMovingTab(e.dataTransfer.getData(mime));
          e.preventDefault();
          if (moving) {
            const key = takeMovingTab(panel.key, moving);
            const place = placeOf(key, slot, group);
            // もうこのペインにあるチャットのタブは、サイドバーの順の所に出す（ほかのウィンドウから戻しただけで、サイドバーの並びを変えない）
            if (typeof place === "number") panel.moveTab(key, paneId, place);
          }
          reset();
          return;
        }
        if (!accepts(e) || !dragging) return;
        e.preventDefault();
        const key = dropped() ?? dragging;
        const place = placeOf(key, slot, group);
        if (typeof place === "number") panel.moveTab(key, paneId, place);
        else place?.();
        reset();
      },
    }),
    /** ペインの中身の上の覆いに付ける（端ならその側に分けて置き、真ん中ならそのペインへ移す） */
    coverProps: (paneId: string) => ({
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const r = e.currentTarget.getBoundingClientRect();
        const next = dropZoneAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
        if (zone?.paneId !== paneId || zone.zone !== next) setZone({ paneId, zone: next });
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (leaving(e) && zone?.paneId === paneId) setZone(null);
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!accepts(e) || !dragging) return;
        e.preventDefault();
        const key = dropped() ?? dragging;
        const split = zone?.paneId === paneId ? splitOfZone(zone.zone) : null;
        if (split) panel.splitPane(paneId, split.dir, split.side, key);
        else panel.moveTab(key, paneId);
        reset();
      },
    }),
  };
}

export type TabDrag = ReturnType<typeof useTabDrag>;
