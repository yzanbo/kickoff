import { isUsableWorktree } from "@shared/foundation/workplace";
import { useState, type CSSProperties } from "react";
import { isUnplaced, reservedRowOf, type MoveReservation } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import { movedConversationNote } from "@shared/workplaceMove/workplaceMoves";
import { workplaceMoveApi } from "./api";
import { aliveWorktree, useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { ChipPicker } from "@/foundation/ui/kit/ChipPicker";
import { useChatWorkplace } from "@/foundation/ui/workplace/useWorkplace";
import { WORKPLACE_SHORT_LABELS } from "@/foundation/ui/workplace/workplace";
import { workplaceDecor, workplaceDecorLines } from "@/foundation/ui/workplace/workplaceDecor";
import { askNewWorktree } from "@/foundation/ui/workplace/newWorktreeAsk";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";
import { moveChatWorkplace, workplaceMoveBlock } from "./moveWorkplace";
import { WorktreeChip } from "@/foundation/ui/workplace/WorktreeChip";
import { useChatDetail } from "@/features/chat/ui";
import { useIsCommonProject } from "@/features/projects/ui";

const NEW = "__new__";

/** 作業場所を移す先の選択肢（本体・いまあるワークツリー・新しいワークツリー。値は本体 ""・ワークツリーのフォルダ・NEW） */
export function useWorkplaceChoices(chat: Pick<Chat, "project_id" | "worktree_path">, reserved: readonly string[] = []) {
  // Git の作業場所を持たないプロジェクト（Git でない・共通）の一覧はコアが空で返すので、移す先は出ない
  const worktrees = useWorktrees(chat.project_id);
  const usable = (worktrees ?? []).filter((w) => w.main || isUsableWorktree(w));
  const values = [...usable.map((w) => (w.main ? "" : w.path)), NEW];
  const kindOf = (main: boolean) => WORKPLACE_SHORT_LABELS[main ? "main" : "worktree"];
  const labels: Record<string, string> = Object.fromEntries(usable.map((w) => [w.main ? "" : w.path, `${kindOf(w.main)}｜${worktreeLabel(w)}`]));
  labels[NEW] = "＋ 新しいワークツリー…";
  // いまの場所と、片付けを予約したワークツリーは選べない
  const current = chat.worktree_path ?? "";
  const disabled: Record<string, string> = { [current]: "いまの作業場所です" };
  for (const path of reserved) disabled[path] = "片付けを予約しているワークツリーなので、移す先にできません";
  /** 選んだ値を作業場所にする（新しいワークツリーはブランチ名と元を聞く。やめたら null）と、確かめの見出しの呼び名 */
  const resolve = async (value: string): Promise<{ place: WorkplaceChoice; label?: string } | null> => {
    if (value === NEW) {
      // はじめの元は、このチャットの作業場所のブランチ（フォルダがもうなければ本体のブランチ）
      const from = await aliveWorktree(chat.project_id, chat.worktree_path);
      const made = await askNewWorktree(chat.project_id, { from, onExisting: "refuse" });
      return made && { place: { kind: "new", ...made } };
    }
    const w = usable.find((x) => (x.main ? "" : x.path) === value);
    if (!w) return null;
    return w.main ? { place: { kind: "main" } } : { place: { kind: "existing", path: w.path }, label: worktreeLabel(w) };
  };
  return { available: worktrees !== undefined && usable.length > 0, values, labels, disabled, current, resolve };
}

/**
 * チャットの見出しの作業場所のチップ: 見た目は WorktreeChip のまま ▾ を付け、押すと移す先を選ぶ。
 * 作業中でも押せる（作業が終わってから移る予約になる）。実行環境を整えるチャットは押せない（理由を説明に）。ワークツリーの一覧がない（Git でない）プロジェクトは押せないチップのまま。
 * 新しいチャットの初めの作業場所を用意している間は、いまの本体ではなく、用意しているワークツリーの名前を出す（押せない。先は送信待ちの予約の行で直す）。
 * チップの後ろの印と説明に添える行は、WorktreeChip と同じく作業場所の飾り（workplaceDecor）から。共通のチャットには作業場所のチップを出さない
 */
export function WorkplaceMoveChip({ chat }: { chat: Chat }) {
  const { place, hue } = useChatWorkplace(chat);
  const decorLines = workplaceDecorLines(chat.project_id, chat.worktree_path, useWorktrees(chat.project_id));
  // 片付けを予約したワークツリー（開いたときに読み直す）
  const [reserved, setReserved] = useState<string[]>([]);
  const choices = useWorkplaceChoices(chat, reserved);
  // 共通のチャットはチップごと出さない（一覧は空でも、プロジェクトから移したチャットは前のブランチ名を持っていて WorktreeChip が描くため）
  const common = useIsCommonProject(chat.project_id);
  const { live } = useChatDetail(chat.id);
  if (common) return null;
  const messages = live?.queue.messages ?? [];
  if (isUnplaced(messages)) return <PlacingChip move={reservedRowOf(messages)!.move} hue={hue} />;
  if (!place.name || !choices.available) return <WorktreeChip chat={chat} />;
  const block = workplaceMoveBlock(chat);
  return (
    <>
      <ChipPicker
        className={place.kind === "missing" ? "worktree-chip tag is-gone" : "worktree-chip tag"}
        data-look="outline"
        hue={hue}
        kind={WORKPLACE_SHORT_LABELS[place.kind]}
        name={place.name}
        tip={[place.title, ...decorLines, `押すと作業場所を変えられます（${movedConversationNote(chat.provider)}）`].join("\n")}
        menuTitle="作業場所を変更"
        values={choices.values}
        labels={choices.labels}
        value={choices.current}
        disabled={choices.disabled}
        inactive={block}
        onOpen={() => void workplaceMoveApi("GET /api/chats/:chatId/workplace", { params: { chatId: chat.id } }).then((c) => setReserved(c.reserved), () => {})}
        onPick={(value) =>
          void choices.resolve(value).then((picked) => {
            if (picked) void moveChatWorkplace(chat, picked.place, picked.label);
          })
        }
      />
      {workplaceDecor.items().map(({ id, Mark }) => Mark && <Mark key={id} projectId={chat.project_id} path={chat.worktree_path} />)}
    </>
  );
}

/** 用意している初めの作業場所（用意に入っていなければ「用意前」。待っている・作れなかったときの理由は予約の行が出す） */
function PlacingChip({ move: { to, stage }, hue }: { move: Pick<MoveReservation, "to" | "stage">; hue: number }) {
  return (
    <span className="worktree-chip tag is-placing" data-look="outline" style={{ "--hue": hue } as CSSProperties} title={`${to.label}で始めます。用意が済んだら、ここから作業場所を変えられます`}>
      <span className="chip-kind">{stage === "waiting" ? "用意前" : "用意中"}</span>
      <span className="chip-name">{to.branch ?? to.label}</span>
    </span>
  );
}
