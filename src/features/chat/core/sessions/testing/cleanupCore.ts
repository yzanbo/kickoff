// 会話の片付けのテストの補助: 本物の組み立て（ゴミ箱・チャット・DB）に、会話を集合で持つ偽の AI をつなぐ。テストからだけ使う
import { TRASH_KEEP_MS, type SessionKeptReason } from "@shared/trash/types";
import { setup } from "@/app/core/testing/testServer";
import { systemClock } from "@/foundation/core/clock";
import type { AgentProvider } from "@/features/ai/core";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { SESSION_SWEEP_GRACE_MS } from "@/features/chat/core/sessions/sessionTrash";

/** 会話を AI の置き場に置いたまま、正式な方法で消す AI（Codex のように、写した先が残る会話は断る） */
export class CliProvider extends ScriptedProvider {
  constructor() {
    super(async () => ({ status: "completed", sessionId: null }));
  }
  /** 残っている会話 → それを写した会話 */
  readonly alive = new Map<string, string[]>();
  readonly asked: string[] = [];
  answer: (id: string) => SessionKeptReason | null = () => null;
  sessionRemoval: AgentProvider["sessionRemoval"] = {
    remove: async (id, guards) => {
      if (!guards.stillUnused()) return { kind: "in_use" };
      this.asked.push(id);
      const reason = this.answer(id) ?? (this.alive.get(id)?.some((copy) => this.alive.has(copy)) ? "referenced" : null);
      if (reason) return { kind: "kept", reason };
      this.alive.delete(id);
      return { kind: "gone" };
    },
    labels: async (ids) => new Map(ids.map((id) => [id, `${id} の話`])),
  };
  sessionExists = async (id: string) => this.alive.has(id);
}

/** 会話の片付けを通すコア（時計・もう片方の Kickoff の答え・会話の写しを動かせる） */
export function prepare(provider: CliProvider = new CliProvider()) {
  // 会話の覚えの時刻は DB が本物の時計で付けるので、止めた時計でなく、本物から進めた長さで持つ（止めると、混んで組み立てに 1 秒かかっただけで、まだ新しい会話と見られる）
  let ahead = 0;
  const now = () => Date.now() + ahead;
  let elsewhere: string[] | "unreadable" = [];
  const t = setup({
    features: ["chat"],
    provider,
    clock: { ...systemClock, now },
    chat: { sessionsElsewhere: (ids) => (elsewhere === "unreadable" ? (ids.length > 0 ? elsewhere : new Set()) : new Set(ids.filter((id) => elsewhere.includes(id)))) },
  });
  const { store, project } = t;
  const newChat = (sessions: string[], parent: number | null = null) => {
    const chat = store.chats.create({ project_id: project.id, title: "c", provider: "codex", status: "completed", parent_chat_id: parent });
    for (const id of sessions) {
      provider.alive.set(id, []);
      store.chats.update(chat.id, { session_id: id });
    }
    return chat;
  };
  return {
    ...t,
    store,
    provider,
    newChat,
    /** copy は source を写した会話 */
    copied: (copy: string, source: string) => {
      provider.alive.get(source)!.push(copy);
      store.sessionSources.add(copy, { source_id: source, source_provider: "codex", source_cwd: project.repo_path });
    },
    usedElsewhere: (ids: string[] | "unreadable") => void (elsewhere = ids),
    /** ms だけ進めて片付ける */
    sweepAfter: (ms: number) => {
      ahead += ms;
      t.trashClock.now = now();
      return t.trashBin.sweep();
    },
    rows: () => store.trash.ofKind("session").map((r) => r.label).sort(),
    remembered: () => store.db.prepare("SELECT session_id FROM agent_sessions ORDER BY session_id").all().map((r) => r.session_id),
  };
}
/** 動かす時計の始まり（prepare を呼んだとき）と、DB が本当の時計で書く時刻とのずれの余裕（ms）。Mac が混んでいると、組み立てとチャットを作るだけで何秒もかかる */
const CLOCK_SLACK_MS = 5 * 60 * 1000;
/** 覚えた会話を片付けの候補にする長さ */
export const HOUR = SESSION_SWEEP_GRACE_MS + CLOCK_SLACK_MS;
/** ゴミ箱の行の期限が過ぎる長さ */
export const EXPIRED = TRASH_KEEP_MS + CLOCK_SLACK_MS;
