// チャットの AI が Kickoff の中を探して開くツール（kickoff_chat の search_kickoff・open_tool_view・open_settings）。
// 探すのは、ほかのツールでは見つからないもの（ツールパネルの画面・設定の節と欄・ゴミ箱の中身・Docker のコンテナ）だけ。探す・開くだけなので聞かずに使う。
// チャットの所と画面への頼みは chat が、画面の中の 1 件は持ち主が登録する（palette は機能を読まない）
import { z } from "zod";
import { defineAiTool, type AiToolGroup, type AiTurn } from "@/foundation/core/aiTools/tool";
import { errorMessage } from "@shared/foundation/errors";
import type { PaletteNames } from "@shared/palette/names";
import { OPEN_SETTINGS_VIEW, OPEN_TOOL_VIEW_VIEW, SEARCH_KICKOFF_VIEW } from "@shared/palette/tools";
import { usableSettings } from "@shared/settings/settingsNames";
import { aiSearchText, findSettings, findView, hitCandidates, nameCandidates, rankCandidates, settingsPlaceLabel, usableViews, type AiSearchCandidate } from "./aiSearch";
import type { PaletteAiItems, PaletteChats, ResolvedToolViewItem } from "./aiTargets";

export interface PaletteToolDeps<P> {
  names: PaletteNames;
  /** chat が登録したチャットの所と頼み方（まだなければツールを出さない） */
  chats(): PaletteChats<P> | null;
  /** 画面の中の 1 件の持ち主が登録したもの */
  items(): readonly PaletteAiItems<P>[];
}

/** 開いたと答える文の結び（画面に頼むだけで、開けたかは待たない） */
const ASKED = "開くよう、画面に頼みました（開けたかは返りません）。";

/** 使い方の文（item の書き方は登録した持ち主ごとに 1 つ。並びは画面の並びで、作る順によらない） */
function instructionsOf<P>(d: PaletteToolDeps<P>): string[] {
  const items = d.items();
  const helps = d.names.views.flatMap((v) => items.filter((i) => i.view === v.id).map((i) => `${v.label}（${v.id}）は${i.help}`));
  return [
    "search_kickoff は、Kickoff の中で、ほかのツールでは見つからないもの（ツールパネルの画面・設定の節と欄・ゴミ箱の中身・Docker のコンテナ）を、名前・読み・英語で探し、開くツールとその引数を返す。チャット・タスク・ノート・ファイル・コミット・ブランチ・PR・Issue・CI・DB の接続とテーブル・ブラウザのタブ・ターミナルは、それぞれのツールや git・gh で探す（ここでは探さない）。",
    `open_tool_view は、このチャットのプロジェクトのツールパネルの画面を開く（ファイル・検索・変更・履歴・DB の画面は、このチャットの作業場所で）。item で、その画面の 1 件を選んだ状態にする: ${helps.join("。")}。open_settings は、設定の節を開き、欄ならそこまで動かして光らせる（id は search_kickoff の返すもの）。`,
    "利用者が「〇〇の設定を開いて」「消した〇〇を出して」「Docker の db を見せて」「タスクの画面で 63 を開いて」のように頼んだときに使う。どれも探す・開くだけなので聞かずに使う。頼まれていないのに開かない。開けたかは返らない。AI に見せない DB の接続と、ゴミ箱の中の AI に見せないノートは、探せず開けない。",
  ];
}

/** Kickoff の中を探して開くツールの組（kickoff_chat の開く組。DB の SQL を開く（45）の次 = 46） */
export function paletteToolGroup<P>(d: PaletteToolDeps<P>): AiToolGroup {
  return {
    server: "kickoff_chat",
    order: 46,
    instructions: () => instructionsOf(d),
    open: () => {
      const chats = d.chats();
      return chats ? paletteTools(d, chats) : null;
    },
  };
}

function paletteTools<P>(d: PaletteToolDeps<P>, chats: PaletteChats<P>) {
  return [
    defineAiTool({
      server: "kickoff_chat",
      name: SEARCH_KICKOFF_VIEW.name,
      title: SEARCH_KICKOFF_VIEW.label,
      description: "Kickoff のツールパネルの画面・設定の節と欄・ゴミ箱の中身・Docker のコンテナを名前で探し、開くツールの引数を返す（探すだけ）",
      input: { query: z.string().trim().min(1).max(100).describe("名前の一部・読み・英語（「テーマ」「てーま」「theme」）。飛び飛びの文字（「dkr」）でも当たる") },
      readOnly: true,
      run: ({ query }, turn) => searchKickoff(d, chats, query, turn),
    }),
    defineAiTool({
      server: "kickoff_chat",
      name: OPEN_TOOL_VIEW_VIEW.name,
      title: OPEN_TOOL_VIEW_VIEW.label,
      description: "このチャットのプロジェクトのツールパネルの画面を開き、item でその 1 件を選んだ状態にする（開くだけ）",
      input: {
        view: z.string().trim().min(1).max(50).describe("画面の id か名前（files・search・changes・history・notes・tasks・db・docker・github・ci・trash・browser）"),
        item: z.string().trim().min(1).max(300).optional().describe("その画面で選ぶ 1 件（書き方は使い方の文。search_kickoff の返す値をそのまま渡してもよい）。省けば画面だけ"),
      },
      async run({ view, item }, turn) {
        const place = chats.place(turn.chatId);
        const target = findView(d.names.views, place.common, view);
        let resolved: ResolvedToolViewItem | null = null;
        if (item !== undefined) {
          const owner = d.items().find((i) => i.view === target.id);
          if (!owner) throw new Error(`「${target.label}」の画面では 1 件を選べません（item を省いて画面だけを開く）`);
          resolved = await owner.resolve(place, item);
        }
        chats.open(turn.chatId, { kind: "tool_view", project_id: place.projectId, worktree: place.worktree, view: target.id, item: resolved?.item ?? null });
        return `ツールパネルの「${target.label}」${resolved ? `で${resolved.label}を選んだ状態` : ""}を${ASKED}`;
      },
    }),
    defineAiTool({
      server: "kickoff_chat",
      name: OPEN_SETTINGS_VIEW.name,
      title: OPEN_SETTINGS_VIEW.label,
      description: "設定の節を開き、欄ならそこまで動かして光らせる（開くだけ。変えるのは利用者）",
      input: { id: z.string().trim().min(1).max(200).describe("search_kickoff の返す設定の id（「app:display」「app:display/settings.theme」「project:basic」）。節・欄の名前がぴったり 1 つなら名前でもよい") },
      run({ id }, turn) {
        const place = chats.place(turn.chatId);
        const { section, item } = findSettings(usableSettings(d.names, place.common), id);
        chats.open(turn.chatId, { kind: "settings", project_id: section.scope === "project" ? place.projectId : null, section: section.id, item: item?.id ?? null });
        return `${settingsPlaceLabel(section.scope, place.common)}の「${section.label}」${item ? `の「${item.label}」` : ""}を${ASKED}`;
      },
    }),
  ];
}

/** 画面・設定と、持ち主が返す 1 件（その画面を開けるチャットだけ）をまとめて探す。持ち主が読めなかったものは断りを添えて残りを返す */
async function searchKickoff<P>(d: PaletteToolDeps<P>, chats: PaletteChats<P>, query: string, turn: AiTurn): Promise<string> {
  const place = chats.place(turn.chatId);
  const views = usableViews(d.names.views, place.common);
  const sources = d.items().flatMap((i) => (i.search && views.some((v) => v.id === i.view) ? [{ view: i.view, search: i.search }] : []));
  const read = await Promise.all(
    sources.map(async ({ view, search }): Promise<{ rows: AiSearchCandidate[]; note: string | null }> => {
      try {
        return { rows: hitCandidates(search.kind, view, await search.list(place)), note: null };
      } catch (e) {
        return { rows: [], note: `${search.kind}は読めませんでした: ${errorMessage(e)}` };
      }
    }),
  );
  const ranked = rankCandidates(query, [...nameCandidates(d.names, place.common), ...read.flatMap((r) => r.rows)]);
  return aiSearchText(query, ranked, read.flatMap((r) => (r.note ? [r.note] : [])));
}
