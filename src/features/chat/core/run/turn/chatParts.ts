// チャット自身が 1 回の実行に足すもの（contributor "chat"・order 30）: システムプロンプトのプロジェクト・作業の進め方・ゴミ箱の行・参照資料の節、
// kickoff-trash の環境変数、記録で引き継ぐ文と一度だけ添える知らせ、読めるフォルダ（添付の保存先・参照資料。作業場所の外の参照資料と添付は書かせない）、会話がなくなっていたときの動かし直し、作業の終わりの会話記録の乗り換え
import { errorMessage } from "@shared/foundation/errors";
import { turnRestrictions } from "@shared/chat/restrictionNotice";
import { isCommonProject } from "@shared/projects/kinds";
import { providerCan } from "@shared/ai/providers";
import { trashCommandEnv } from "@/features/trash/core/index";
import { projectSection, referenceSection, TRASH_SECTION, workSection } from "@/features/chat/core/prompt/system";
import { switchAfterCompact } from "@/features/chat/core/sessionSwitch";
import { readOnlyReferences, referenceDirectories } from "@/features/chat/core/turnFolders";
import type { RunnerDeps } from "@/features/chat/core/run/runnerTypes";
import type { ChatRun } from "@/features/chat/core/run/chatRun";
import { userProjectsForCommonChat } from "@/features/chat/core/tools/projectScope";
import { turnProjects, type TurnContributor } from "./contributor";
import { continueWithoutSession } from "./missingSession";
import { handoffToSend } from "./pendingHandoff";

export function chatTurnParts(deps: RunnerDeps, runtime: ChatRun): TurnContributor {
  return {
    name: "chat",
    order: 30,
    async contribute(ctx) {
      const { chat, project, cwd, kind, localCommand, perTurn } = ctx;
      // 次に送るものに一度だけ添える知らせ（利用者が作業場所を移す予約を取り消したときなど）。手で圧縮する実行には添えず、取り出したら外す
      const sendsContext = kind !== "compact" && !localCommand;
      const note = sendsContext ? runtime.pendingNote : null;
      if (sendsContext) runtime.pendingNote = null;
      runtime.told = [];
      // 記録で引き継ぐ文（巻き戻し・分岐・子チャット・作業場所を移したので新しい会話にした AI）。新しい会話で作業が最後まで終わるまで送るたびに添える（手での圧縮には添えない）
      const handoff = sendsContext ? await handoffToSend(deps, ctx) : null;
      const references = referenceSection(project);
      // 共通のチャット（ノートのチャットはノートの横で話すので除く）には、利用者のプロジェクトの名前を伝える（送るたびに引き直す。一覧は notes・guard と同じもの）
      const common = isCommonProject(project);
      const commonChat = common && chat.note_path === null ? { projectNames: userProjectsForCommonChat(turnProjects(perTurn, () => deps.store.projects.list())).map((p) => p.name) } : null;
      return {
        // rm の代わりに Kickoff のゴミ箱へ入れる kickoff-trash を PATH に足す（どこで消しても、どのチャットが消したか分かるようにチャットの ID も）
        ...(deps.trashCommand ? { env: trashCommandEnv(deps.trashCommand, chat.id) } : {}),
        // 添付ファイルの保存先と参照資料を読めるようにする（添付と、作業場所の外の参照資料は Bash の砂場で書かせない）
        readableDirs: [...(deps.attachments ? [deps.attachments.dir] : []), ...referenceDirectories(project)],
        readOnlyDirs: [...(deps.attachments ? [deps.attachments.dir] : []), ...readOnlyReferences(project, cwd)],
        promptSections: [projectSection(project, cwd, turnRestrictions(chat, common).editScope, commonChat), workSection(common, providerCan(chat.provider, "claude_code_tools")), ...(deps.trashCommand ? [TRASH_SECTION] : []), ...(references ? [references] : [])],
        turnContext: note,
        // 引き継ぐ文を添えて動かす。続ける会話が AI の側にもうなければ、記録で引き継いで新しい会話で動かし直す（AI の切り替えの包み order 40 の外側）
        around: (run) => continueWithoutSession(deps, ctx, run, { handoff, told: () => runtime.told }),
      };
    },
    // 圧縮した作業が最後まで終わったら、直近の区切りだけの新しいセッションに乗り換える（会話記録が大きくなり続けないように。失敗しても作業は止めない）
    async afterTurn(end) {
      const chat = deps.store.chats.get(end.chatId);
      if (end.status !== "completed" || end.cwd === null || !chat) return;
      await switchAfterCompact({ store: deps.store, provider: deps.providers[chat.provider], trash: deps.sessionTrash }, end.chatId, end.cwd, end.since).catch((e: unknown) =>
        console.warn(`[session] 会話記録を乗り換えられませんでした: ${errorMessage(e)}`),
      );
    },
  };
}
