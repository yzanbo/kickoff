import "./PanelTab.css";
import "./PanelTabMarks.css";
import { Pin, type LucideIcon } from "lucide-react";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { matchKeyOf, useCommandKeys } from "@/foundation/ui/commands";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { itemKeys } from "@/foundation/ui/kit/keys";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { useOverflowCompact, useOverflowLevel } from "@/foundation/ui/hooks/useOverflowCompact";
import type { TabGroupBadge } from "@/features/panel/ui/kind";

/**
 * パネルのタブ 1 つ（右のパネル・下のパネルで共通）。タブのどこを押しても表示し（名前のボタンの押せる範囲を CSS でタブ全体に広げる）、× で閉じる。
 * onRename があれば名前のダブルクリック・ピントがあるときの名前を変えるキー（一覧の物と同じ itemKeys.rename。既定は Enter）で名前を変え始め、
 * editor がある間は名前の代わりに入力欄を出す（チャットのタブ）。
 * pinHue があればいちばん左にピンを出す（ピン留めしたチャット。サイドバーの「固定」と同じく、まっすぐのピンをそのプロジェクトの色で塗る）。extra は右のパネルで足す属性（ドラッグ・右クリックのメニュー）、className はドラッグで落とす位置の印など。
 * after は名前のすぐ後ろ（子チャットの動きの印）。twoLine なら、グループ・作業場所のバッジを名前の下の行に置く（「表示」のメニューの「タブに出す項目」の「2 行で表示」）。
 * 作業場所のバッジ（tag）は、入る幅があるときだけ「本体 | main」「WT | ブランチ」、入らなければ「本体」・ブランチ名だけ（省く）にする（useOverflowCompact。
 * 2 行のタブはバッジの行、1 行のタブは名前ごと見るので、名前を省くことになるならブランチ名を隠す。名前のボタンは flex: 1 なので max-content の幅を測れず、
 * 省かれた幅で見る = neededWidth）。
 * 名前に添えたもの（番号 prefix・状態のバッジ marks・1 行のときのグループと作業場所のバッジ）は名前より先には縮めず、名前に NAME_KEEP_PX を残せないタブでだけ、
 * 状態のバッジ・グループと作業場所のバッジ・番号の順に外す（useOverflowLevel。名前のボタンで測る。ボタンの幅はタブの幅で決まり中身によらないので、外しても行ったり来たりしない）
 */
export function PanelTab({
  active,
  icon: Icon,
  iconClass,
  badge,
  label,
  prefix,
  marks,
  marksKey,
  after,
  group,
  tag,
  tagKey,
  twoLine = false,
  title,
  className,
  extra,
  onSelect,
  onClose,
  closeLabel,
  dirty = false,
  onRename,
  editor,
  lead,
  pinHue = null,
}: {
  active: boolean;
  icon: LucideIcon;
  iconClass?: string;
  /** 名前の前に置く種類のバッジ（ノート・サブ・子）。タブの枠もその種類の色にする（kind で色を分ける。CSS の .tab-kind-<kind>） */
  badge?: { text: ReactNode; kind: string };
  label: string;
  /** 名前の前に薄く添える文（チャットのタスクの番号。名前を変えている間も欄の前に出す） */
  prefix?: string;
  /** 名前のすぐ後ろに添えるバッジ（チャットのタスクの状態。2 行のタブでも名前の行に置く） */
  marks?: ReactNode;
  /** marks の中身が変わったら測り直すためのキー（タスクの状態） */
  marksKey?: string;
  /** 名前のすぐ後ろに添えるもの（子チャットの動きの印 ChildActivityMark。marks の後ろ。2 行のタブでも名前の行に置く） */
  after?: ReactNode;
  /** チャットのグループ（名前の後ろに、グループの色のバッジで添える。グループなしなら出さない） */
  group?: TabGroupBadge;
  /** グループのバッジの後ろに添えるもの（作業場所のバッジ TabWorkplaceBadge） */
  tag?: ReactNode;
  /** tag の中身が変わったら測り直すためのキー（作業場所とブランチ） */
  tagKey?: string;
  /** 2 行にする（名前の下の行にグループ・作業場所のバッジ） */
  twoLine?: boolean;
  /** 名前にマウスを乗せたときの説明（なければ名前） */
  title?: string;
  className?: string;
  extra?: HTMLAttributes<HTMLDivElement>;
  onSelect: () => void;
  onClose: () => void;
  /** 閉じるボタンの名前（なければ「〜 のタブを閉じる」。分けたペインのチャットは「一覧のペインに戻す」） */
  closeLabel?: string;
  /** 保存していない変更がある（ファイルのタブ）。閉じるボタンを「●」にし、乗せたときだけ × にする（VS Code と同じ。細い・表示中でないタブでも出す） */
  dirty?: boolean;
  /** アイコンの代わりに名前の前に置くもの（チャットのタブの状態の印） */
  lead?: ReactNode;
  /** ピン留めしたチャットのタブなら、そのチャットのプロジェクトの色相（いちばん左にピンをその色で出す）。ピン留めでなければ null */
  pinHue?: number | null;
  /** 名前のダブルクリックで名前を変え始める */
  onRename?: () => void;
  /** 名前を変えている途中なら、入力欄の初めの値・上限・空にできるか・決定・取り消し */
  editor?: { initial: string; maxLength: number; allowEmpty?: boolean; onSubmit: (name: string) => void; onCancel: () => void };
}) {
  const pin = pinHue !== null && <Pin size={12} className="panel-tab-pin" style={{ "--hue": `${pinHue}` } as CSSProperties} aria-label="ピン留め" />;
  const groupBadge = group && (
    <span className="panel-tab-group-name tag" style={group.hue === null ? undefined : ({ "--hue": group.hue } as CSSProperties)}>
      {group.name}
    </span>
  );
  const lines = twoLine && Boolean(groupBadge || tag);
  // 番号とバッジは自分の入れ物で包む（太字・未読の文字の色を名前だけに当て、名前を省いても残すため。PanelTab.css）
  const prefixText = prefix && <span className="panel-tab-prefix">{prefix}</span>;
  const marksBox = marks && <span className="panel-tab-marks">{marks}</span>;
  // 作業場所のバッジのブランチ名が入るか（2 行ならバッジの行、1 行なら名前のボタンの中で見る）
  const { ref: measureRef, compact: placeShort } = useOverflowCompact<HTMLElement>(`${prefix ?? ""}|${label}|${group?.name ?? ""}|${tagKey ?? ""}|${lines}`, { measure: neededWidth });
  const measure = tag ? measureRef : undefined;
  // 名前が細りすぎるなら、添えたものを外して名前に回す（1 で状態のバッジ、2 で 1 行のときのグループと作業場所のバッジ、3 で番号も。
  // ブランチ名を省くと名前の幅が変わるので、そのときも測り直す）
  const decorated = Boolean(prefix || marks || (!lines && (groupBadge || tag)));
  const roomKey = `${prefix ?? ""}|${label}|${marksKey ?? ""}|${group?.name ?? ""}|${tagKey ?? ""}|${lines}|${placeShort}`;
  const { ref: roomRef, level: roomLevel } = useOverflowLevel<HTMLElement>(3, roomKey, { measure: nameRoomNeeded });
  // 名前のボタンは、名前の幅のほかに、1 行のときは作業場所のバッジも測る
  const setLabelEl = (el: HTMLButtonElement | null) => {
    roomRef.current = decorated ? el : null;
    if (!lines && tag) measureRef.current = el;
  };
  const renameKey = useCommandKeys(itemKeys.rename);
  return (
    <div
      className={cx(
        "panel-tab",
        active && "active",
        dirty && "dirty",
        twoLine && "two-line",
        placeShort && "place-short",
        decorated && roomLevel > 0 && "marks-short",
        decorated && roomLevel > 1 && "tags-short",
        decorated && roomLevel > 2 && "prefix-short",
        badge && `panel-tab-typed tab-kind-${badge.kind}`,
        className,
      )}
      role="tab"
      aria-selected={active}
      {...extra}
    >
      {editor ? (
        <span className="panel-tab-label editing">
          {pin}
          {lead ?? <Icon size={12} className={iconClass} aria-hidden />}
          {prefixText}
          <InlineName initial={editor.initial} maxLength={editor.maxLength} allowEmpty={editor.allowEmpty} className="panel-tab-input" onSubmit={editor.onSubmit} onCancel={editor.onCancel} />
        </span>
      ) : (
        <button
          ref={setLabelEl}
          className="panel-tab-label"
          onClick={onSelect}
          onDoubleClick={onRename}
          // タブにピントがあるときは、名前を変えるキーで名前を変え始める（名前を変えられるタブだけ。開くのは押す・Space）
          onKeyDown={
            onRename
              ? (e) => {
                  if (!matchKeyOf(e, itemKeys.rename)) return;
                  e.preventDefault();
                  onRename();
                }
              : undefined
          }
          title={onRename ? `${title ?? label}（ダブルクリック${renameKey ? `・${renameKey} ` : ""}で名前を変更）` : (title ?? label)}
        >
          {pin}
          {lead ?? <Icon size={12} className={iconClass} aria-hidden />}
          {lines ? (
            // 2 行: 上に種類のバッジと名前、下にグループ・作業場所のバッジ
            <span className="panel-tab-lines">
              <span className="panel-tab-line">
                {badge && <span className="panel-tab-kind tag">{badge.text}</span>}
                {prefixText}
                <span className="panel-tab-name">{label}</span>
                {marksBox}
                {after}
              </span>
              <span ref={measure} className="panel-tab-line panel-tab-tags">
                {groupBadge}
                {tag}
              </span>
            </span>
          ) : (
            <>
              {badge && <span className="panel-tab-kind tag">{badge.text}</span>}
              {prefixText}
              <span className="panel-tab-name">{label}</span>
              {marksBox}
              {after}
              {groupBadge}
              {tag}
            </>
          )}
        </button>
      )}
      {/* 名前を変えている間は、入力欄の ✓ / ✕ と並ばないよう閉じるを隠す */}
      {!editor && (
        <CloseButton label={closeLabel ?? `${label} のタブを閉じる`} command="panel.closeTab" iconSize={12} className={cx("panel-tab-close", dirty && "dirty")} onClick={onClose} />
      )}
    </div>
  );
}

/**
 * 名前に残したい幅（px。4 文字ほど）。名前がこれより細るなら、添えた状態のバッジ、グループと作業場所のバッジ、番号の順に外す
 * （タブを見分けるのは名前。外したものは乗せたときの説明とチャットの見出しにある）
 */
const NAME_KEEP_PX = 48;

/** いま出している添えたものを残したまま、名前に NAME_KEEP_PX（名前がそれより短ければ名前の幅）を残すのに要るボタンの幅（足りていればいまの幅 = 入る） */
function nameRoomNeeded(el: HTMLElement): number {
  const name = el.querySelector<HTMLElement>(".panel-tab-name");
  return name ? el.clientWidth + Math.max(0, Math.min(NAME_KEEP_PX, name.scrollWidth) - name.clientWidth) : el.clientWidth;
}

/** ふつうの表示に要る幅: いまの幅に、要素とその中の文字（span）のうちいちばん省かれている幅を足したもの（省かれていなければいまの幅 = 入る） */
function neededWidth(el: HTMLElement): number {
  return el.clientWidth + Math.max(0, ...[el, ...el.querySelectorAll<HTMLElement>("span")].map((e) => e.scrollWidth - e.clientWidth));
}
