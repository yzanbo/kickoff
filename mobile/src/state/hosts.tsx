// つないだ本体の一覧と、本体ごとのつながり（HostSession）をアプリ全体で 1 つずつ持つ。
// 表に出ている間だけつなぎ、裏に回したら止める（裏の知らせはプッシュに頼る）
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState } from "react-native";
import * as SecureStore from "expo-secure-store";
import { findGoneChats } from "@shared/chat/goneChats";
import { createSerial } from "@shared/foundation/serial";
import { HostRegistry, planLinks, type HostRecord } from "../lib/hosts";
import { HostSession, type SessionState } from "./hostSession";
import { forgetClosedGroups } from "./closedGroups";
import { draftBook, forgetHostDrafts } from "./drafts";
import { forgetPrNoticesSeen } from "./prNoticeSeen";
import { draftedChatIds, settleDeletedChats, withQuestion } from "../lib/drafts";

interface HostsValue {
  hosts: HostRecord[];
  loaded: boolean;
  registry: HostRegistry;
  /** 本体のつながり（なければ null。一覧を読む前・外した本体） */
  session(hostId: string): HostSession | null;
  reload(): Promise<void>;
}

const HostsContext = createContext<HostsValue | null>(null);

/** 消えたチャットの書きかけを片付ける（始まらずに消えたチャットと、もう見分けられないチャットの分は「新しいチャット」の欄へ移す） */
async function settleDrafts(s: HostSession, ids: readonly number[]): Promise<void> {
  const book = draftBook(s.hostId);
  await book.load();
  await settleDeletedChats(book, ids, async (gone) => (await s.client.api("GET /api/unstarted-chats", { query: { ids: gone.join(",") } })).chat_ids);
}

/** もうないチャットの書きかけを片付ける（切れていた間に消えたチャットは、知らせ chat_deleted が届かない。一覧を読めなければ、次につながったときに確かめる） */
async function forgetGoneChats(s: HostSession): Promise<void> {
  const book = draftBook(s.hostId);
  await book.load();
  const gone = await findGoneChats(draftedChatIds(book.get()), (archived) => s.client.api("GET /api/chats", { query: { archived: archived ? "1" : "0" } }));
  await settleDrafts(s, gone);
}

export function HostsProvider({ children }: { children: ReactNode }) {
  const registry = useMemo(() => new HostRegistry(SecureStore), []);
  const [hosts, setHosts] = useState<HostRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const sessions = useRef(new Map<string, HostSession>());
  const [serial] = useState(() => createSerial<string>());

  const sync = useCallback(async () => {
    const list = await registry.list();
    // トークンを読み終えてから、待たずにまとめて変える
    const read = await Promise.all(list.map(async (h) => ({ host_id: h.host_id, url: h.url, token: await registry.token(h.host_id) })));
    const plan = planLinks(read, new Map([...sessions.current].map(([id, s]) => [id, s.client.access])));
    for (const id of plan.gone) {
      sessions.current.get(id)?.stop();
      sessions.current.delete(id);
      // 外した本体の書きかけ・片付けのボトムシートを開いた覚えは残さない
      void forgetHostDrafts(id);
      void forgetPrNoticesSeen(id);
      void forgetClosedGroups(id);
    }
    for (const { hostId, access } of plan.open) {
      sessions.current.get(hostId)?.stop();
      const s = new HostSession(hostId, access.url, access.token);
      sessions.current.set(hostId, s);
      // 消したチャットの書きかけ・答えた（ほかの端末でも・時間切れも）質問の書きかけを消す（チャットの画面を開いていなくても）
      const book = draftBook(hostId);
      s.onEvent((e) => {
        if (e.type === "chat_deleted") void settleDrafts(s, [e.id]).catch(() => {});
        else if (e.type === "approval_resolved") book.update((d) => withQuestion(d, e.chat_id, e.id, null));
      });
      s.onOpen(() => void forgetGoneChats(s).catch(() => {}));
      if (AppState.currentState === "active") s.start();
    }
    setHosts(list);
    setLoaded(true);
  }, [registry]);
  // 重ねて頼まれたら 1 つずつ順に読む（先に読んだ古い一覧で、あとから登録した本体を外さない）
  const reload = useCallback(() => serial("hosts", sync), [serial, sync]);

  useEffect(() => {
    void reload();
    const sub = AppState.addEventListener("change", (state) => {
      for (const s of sessions.current.values()) {
        if (state === "active") s.start();
        else s.stop();
      }
    });
    return () => sub.remove();
  }, [reload]);

  const value = useMemo<HostsValue>(() => ({ hosts, loaded, registry, session: (id) => sessions.current.get(id) ?? null, reload }), [hosts, loaded, registry, reload]);
  return <HostsContext.Provider value={value}>{children}</HostsContext.Provider>;
}

export function useHosts(): HostsValue {
  const value = useContext(HostsContext);
  if (!value) throw new Error("HostsProvider の外です");
  return value;
}

/** つながりがない（一覧を読む前・外した本体）ときの様子（読むたびに同じ物を返す。作り直すと、React が変わったとみなして描き直しが止まらない） */
const STOPPED: SessionState = { kind: "stopped" };
const NEVER_CHANGES = () => () => {};

/** その本体のつながりと、つながりの様子（変わったら描き直す） */
export function useHostSession(hostId: string): { session: HostSession | null; state: SessionState } {
  const { session: get, hosts } = useHosts();
  const session = useMemo(() => get(hostId), [get, hostId, hosts]);
  const state = useSyncExternalStore(session?.onState ?? NEVER_CHANGES, () => session?.state ?? STOPPED);
  return { session, state };
}
