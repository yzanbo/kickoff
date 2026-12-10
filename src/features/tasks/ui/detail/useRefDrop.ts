import { useState, type DragEvent } from "react";
import { chatLabelText } from "@shared/chat/chatLabel";
import type { TaskRef } from "@shared/tasks/types";
import { sendEach } from "@/foundation/ui/kit/ask";
import { useDragEnd } from "@/foundation/ui/kit/drag/dragKind";
import { showDropHint } from "@/foundation/ui/kit/DropHint";
import { knownChat } from "@/features/chat/ui";
import { CHAT_DRAG } from "@/features/chatList/ui";
import { FILE_DRAG } from "@/features/files/ui";
import { NOTE_DRAG } from "@/features/notes/ui";
import { movingMimeOf, parseMovingTab } from "@/features/panel/ui";
import { useProjects } from "@/features/projects/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { dropEffectFor, planRefDrop, refDropHint, urlsOf, type DroppedRefs, type RefCandidate } from "@/features/tasks/ui/refDropModel";
import { refLabelOf, refTaskOf } from "@/features/tasks/ui/refModel";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import { TASK_DRAG } from "@/features/tasks/ui/taskDrag";

const CHAT_TAB = movingMimeOf("chat");
const BROWSER_TAB = movingMimeOf("browser");
const URI_LIST = "text/uri-list";

/** 中身を落とすまで読めないもの（ほかのアプリの URL・パネルのタブ。Kickoff の中の物はつかんだときに覚えている） */
type Unread = "unread";

/** ほかのアプリ・パネルのタブ・リンクから運んでいる URL か（Finder のファイルは URL の行も持つので除く） */
const isUrlDrag = (types: readonly string[]) => types.includes(URI_LIST) && !types.includes("Files");

/**
 * いま重ねている物（dragover。ここでは中身を読めないので、Kickoff の中の物はつかんだときの覚えで読み、タブ・URL は落とすまで分からない）。受けない物なら null。
 * サイドバーの行はリンクなので URL の行も持つ。中の種類を先に見る
 */
function draggingRefs(e: DragEvent): DroppedRefs | Unread | null {
  const types = e.dataTransfer.types;
  const note = NOTE_DRAG.isIn(e) ? NOTE_DRAG.current() : undefined;
  if (note) return { kind: "note", ...note };
  const chats = CHAT_DRAG.isIn(e) ? CHAT_DRAG.current() : undefined;
  if (chats) return { kind: "chat", ids: chats };
  const files = FILE_DRAG.isIn(e) ? FILE_DRAG.current() : undefined;
  if (files) return { kind: "file", ...files };
  const task = TASK_DRAG.isIn(e) ? TASK_DRAG.current() : undefined;
  if (task) return { kind: "task", ...task };
  return types.includes(CHAT_TAB) || types.includes(BROWSER_TAB) || isUrlDrag(types) ? "unread" : null;
}

/** 落とした物を読む（重ねている間と同じ順。読めなければ null） */
function droppedRefs(e: DragEvent): DroppedRefs | null {
  const data = e.dataTransfer;
  const note = NOTE_DRAG.read(e);
  if (note) return { kind: "note", ...note };
  const chats = CHAT_DRAG.read(e);
  if (chats) return { kind: "chat", ids: chats };
  const files = FILE_DRAG.read(e);
  if (files) return { kind: "file", ...files };
  const task = TASK_DRAG.read(e);
  if (task) return { kind: "task", ...task };
  const tab = parseMovingTab(data.getData(CHAT_TAB) || data.getData(BROWSER_TAB))?.tab;
  if (tab?.kind === "chat") return { kind: "chat", ids: [tab.id] };
  if (tab?.kind === "browser") return { kind: "url", urls: [tab.url] };
  return isUrlDrag(data.types) ? { kind: "url", urls: urlsOf(data.getData(URI_LIST)) } : null;
}

/**
 * 1 件の画面の参考資料の欄へ落として足す（ノート・ファイル・フォルダ・チャット・タスク・URL。何件でもまとめて）。足さないもの（ほかのプロジェクトのノートなど）は
 * 重ねている間はカーソルの横に理由を出し（1 つも足せなければ落とせない）、落としたあとはコアに断られたものと一緒にまとめて知らせる。
 * over は重ねている間（blocked は落とせない理由）。props を欄の入れ物に広げる
 */
export function useRefDrop(projectId: number, number: number, refs: readonly TaskRef[]) {
  const [over, setOver] = useState<{ blocked: string | null } | null>(null);
  // 中の物が stopPropagation した・重ねたままやめたときも、ドラッグが終われば印を消す
  useDragEnd(() => setOver(null), over !== null);
  const { projectsById } = useProjects();
  const own = { projectId, number };

  /** 知らせの行の名前（ノート・ファイルはパス、タスクは番号（ほかのプロジェクトは名前を前に）、チャットは名前） */
  const nameOf = (c: RefCandidate): string => {
    const chat = c.kind === "chat" ? knownChat(Number(c.target)) : undefined;
    const pointed = refTaskOf(c)?.projectId;
    const project = pointed == null ? null : (projectsById.get(pointed)?.name ?? null);
    return `「${refLabelOf(c, chat ? chatLabelText(chat, "ui") : undefined, { project }).tip}」`;
  };

  const add = async (dropped: DroppedRefs) => {
    const plan = planRefDrop(dropped, own, refs, location.origin);
    const skipped = plan.refused.map((r) => `${nameOf(r)}: ${r.reason}`);
    await sendEach(plan.add, { title: "参考資料に足せませんでした", nameOf, skipped }, async (c) => {
      putTaskDetail(projectId, await tasksApi("POST /api/projects/:projectId/tasks/:number/refs", { params: own, body: { kind: c.kind, target: c.target, memo: null } }));
    });
  };

  return {
    over: over !== null,
    blocked: over?.blocked ?? null,
    props: {
      onDragOver: (e: DragEvent) => {
        const now = draggingRefs(e);
        if (now === null) return;
        e.stopPropagation();
        const hint = refDropHint(now === "unread" ? null : planRefDrop(now, own, refs, location.origin));
        const blocked = hint?.tone === "blocked" ? hint.text : null;
        if (over === null || over.blocked !== blocked) setOver({ blocked });
        if (hint) showDropHint(hint.text, e.clientX, e.clientY, hint.tone);
        // 落とせないときは既定の動き（落とせない）のまま
        if (blocked) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = dropEffectFor(e.dataTransfer.effectAllowed);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
      },
      onDrop: (e: DragEvent) => {
        setOver(null);
        const dropped = droppedRefs(e);
        if (dropped === null) return;
        e.preventDefault();
        e.stopPropagation();
        void add(dropped);
      },
    },
  };
}
