// ワークツリーの手続き（一覧・作る・ブランチ名の案・［AI で整える］）。ルート・作業場所の土台の「作る人」・PR の取り出し・ゴミ箱から戻すは、ここを通って作る
import type { BranchSuggestions } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { WorktreeEnvSetupResult } from "@shared/worktrees/envTypes";
import { gitRefs } from "@/features/git/core/index";
import { canAsk, type AiApi } from "@/features/ai/core/index";
import { requireFree, type ChatRunPort, type ChatStoreDeps } from "@/features/chat/core/index";
import { hasGitWorkplace } from "@/features/projects/core/index";
import { asInvalid, Invalid } from "@/foundation/core/errors";
import type { ResolvedBase } from "@/foundation/core/workplace/bases";
import type { WorktreeHow, WorktreeMaking } from "@/foundation/core/workplace/kit";
import { assertBranchName } from "@/foundation/core/workplace/reads";
import { listWorktrees, worktreeRootFor } from "@/foundation/core/workplace/worktrees";
import type { WorktreeBaseStatuses } from "./bases/facts";
import { worktreeOriginOf } from "./bases/origin";
import type { WorktreeBaseRecords } from "./bases/record";
import { branchSuggestPrompt, parseBranchSuggestions } from "./branchSuggest";
import { attachWorktreeHues } from "./colors";
import { addWorktree } from "./create";
import type { WorktreeStores } from "./db/stores";
import type { WorktreeEnvService } from "./env/service";
import { envSetupPrompt, envSetupTitle } from "./env/setupPrompt";
import type { HeadWatch } from "./headWatch";

export interface WorktreeServiceDeps {
  store: Pick<WorktreeStores, "worktreeColors"> & Pick<ChatStoreDeps, "chats">;
  envs: WorktreeEnvService;
  bases: WorktreeBaseRecords;
  baseStatuses: Pick<WorktreeBaseStatuses, "attach">;
  headWatch: HeadWatch;
  /** 一覧の中身が変わった（画面に取り直させる） */
  changed(projectId: number): void;
  runner: ChatRunPort;
  /** ブランチ名の案を聞く AI */
  providers: AiApi["providers"];
}

/** 作ったワークツリー（create の答え） */
export interface CreatedWorktree {
  worktree: GitWorktree | undefined;
  /** もうあるワークツリーを使ったのではない（取り出しただけのブランチでも true。消してよいかは how で見る） */
  created: boolean;
  how: WorktreeHow;
  base: ResolvedBase | null;
  list: GitWorktree[];
}

export class WorktreeService {
  /** 作っている途中のワークツリーの一番上のフォルダ */
  private readonly makingRoots: string[] = [];

  constructor(private readonly deps: WorktreeServiceDeps) {}

  /** いま作っている途中か（取り出し終えて Git の印が外れたあとの、node_modules を写す・実行環境を整える間も） */
  making(root: string): boolean {
    return this.makingRoots.includes(root);
  }

  /**
   * 画面に返す一覧（ワークツリーの実行環境・作業場所の色・元のブランチの様子を付ける。一覧を返す所はどれもここを通す = 答えによって元の行が出たり消えたりしないように）。
   * 実行環境は待つ前に付ける（一覧にないフォルダの覚えを消すので、Git を待つ間に足したワークツリーの分まで消さないため）
   */
  async present(project: Project, list: GitWorktree[]): Promise<GitWorktree[]> {
    const dressed = attachWorktreeHues(this.deps.store, project.id, this.deps.envs.attach(project.id, list));
    return this.deps.baseStatuses.attach(project, dressed);
  }

  /**
   * 作業場所の一覧（画面に出すものは付けない。全変更の数が使う）。Git の作業場所を持たないプロジェクト（Git で管理していないフォルダ・共通）は、ワークツリーのないもの（空）として返す
   * （Git の状態の repo: false と同じ扱い。失敗にすると、画面が取り直し続ける。画面は一覧が空なら作業場所を選ばせない）。
   * HEAD の見張りを一覧に合わせる（ブランチを替えた・コミットした・プッシュした・ワークツリーを足した消したら worktrees_changed で知らせ、画面が取り直す）
   */
  async places(project: Project): Promise<GitWorktree[]> {
    if (!(await hasGitWorkplace(project))) return [];
    const list = await listWorktrees(project.repo_path);
    await this.deps.headWatch.watch(project.id, project.repo_path, list);
    return list;
  }

  /** 画面の一覧 */
  async list(project: Project): Promise<GitWorktree[]> {
    return this.present(project, await this.places(project));
  }

  /**
   * ワークツリーを作る（ブランチがあれば取り出し、同じブランチのものがあれば使い回す）。新しく作ったときだけ実行環境（ポートの範囲・組の名前）を整える。
   * 元（base）を番号に直すのも、食い違いを断るのもここだけ（bases/origin.ts）。省けば fromDir（省けば本体）のいまのブランチから作る。
   * onlyNew なら、もうあるブランチ・ワークツリーは使わずに断る（作る人の WorkplaceCreator と同じ）。making は途中で止める合図など（同じく WorktreeMaking）。
   * 何から作ったかは覚えておく（bases/record.ts）。worktree は作った・使い回したワークツリー、base は新しいブランチを作った元（取り出しただけなら null）、list は色を付けていない一覧
   */
  async create(project: Project, branch: string, { base = null, fromDir = project.repo_path, onlyNew = false, making }: { base?: WorktreeBase | null; fromDir?: string; onlyNew?: boolean; making?: WorktreeMaking } = {}): Promise<CreatedWorktree> {
    await assertBranchName(branch);
    const root = await worktreeRootFor(project.repo_path, branch);
    this.makingRoots.push(root);
    try {
      return await this.createAt(project, branch, { base, fromDir, onlyNew, making });
    } finally {
      this.makingRoots.splice(this.makingRoots.indexOf(root), 1);
    }
  }

  private async createAt(project: Project, branch: string, { base, fromDir, onlyNew, making }: { base: WorktreeBase | null; fromDir: string; onlyNew: boolean; making?: WorktreeMaking }): Promise<CreatedWorktree> {
    const repo = project.repo_path;
    const origin = await worktreeOriginOf(repo, branch, { base, fromDir, onlyNew, recorded: await this.deps.bases.of(repo, branch) });
    const { list, how } = await addWorktree(repo, branch, {
      origin,
      onlyNew,
      making,
      onCreated: async (made) => {
        await this.deps.envs.prepare(project, made);
      },
    });
    await this.deps.bases.made({ projectId: project.id, repo, branch, how, base: origin.base });
    // フォルダができた時点の見張りの知らせで取り直した一覧には、まだ元の記録がない
    if (how !== "reused") this.deps.changed(project.id);
    return { worktree: list.find((w) => w.branch === branch && !w.main), created: how !== "reused", how, base: origin.base, list };
  }

  /** やりたいことの概要から、ブランチ名の案を AI に出してもらう（軽いモデルで 1 回だけ。いまあるブランチと同じ名前は除く。案が作れなければ 400） */
  async suggestBranches(project: Project, summary: string): Promise<BranchSuggestions> {
    const provider = this.deps.providers[project.provider];
    if (!canAsk(provider)) throw new Invalid("このプロジェクトの AI は、ブランチ名の提案に対応していません");
    const taken = (await hasGitWorkplace(project)) ? (await gitRefs(project.repo_path)).branches.map((b) => b.name) : [];
    const answer = await provider.ask(branchSuggestPrompt(summary, taken), { model: "light" }).catch(asInvalid);
    const branches = parseBranchSuggestions(answer, taken);
    if (branches.length === 0) throw new Invalid("ブランチ名の案を作れませんでした。やりたいことを少し詳しく書いて、もう一度試してください");
    return { branches };
  }

  /**
   * ［AI で整える］（利用者が押したときだけ）: 覚えのないワークツリー（Kickoff の外で作ったものなど）なら先に手順を流し、
   * そのワークツリーで新しいチャット「実行環境を整える（ブランチ）」を始める（Git で管理していないファイルだけを書ける。選択はプロジェクトの既定）。
   * 同じワークツリーの［AI で整える］のチャットが作業中なら 409・そのワークツリーを片付け中でも 409
   */
  startEnvSetup(project: Project, folder: string): Promise<WorktreeEnvSetupResult> {
    // 一覧を読む・手順を流す間に、そのワークツリーを片付けられないように
    return this.deps.runner.enterWorkplace(folder, () => this.prepareEnvSetup(project, folder));
  }

  private async prepareEnvSetup(project: Project, folder: string): Promise<WorktreeEnvSetupResult> {
    const { store, runner, envs } = this.deps;
    const list = await listWorktrees(project.repo_path);
    const worktree = list.find((w) => w.path === folder && !w.main);
    if (!worktree) throw new Invalid("このプロジェクトのワークツリーではありません");
    requireFree(
      store.chats.inWorktree(project.id, folder).flatMap((r) => (r.untracked_only ? [r.id] : [])),
      (chatId) => runner.occupiedBy(chatId),
      "このワークツリーの実行環境を整えるチャットが作業中です。終わってから押してください",
    );
    const input = await envs.setupInput(project, worktree);
    const chat = await runner.start({ projectId: project.id, prompt: envSetupPrompt(input), title: envSetupTitle(input.label), worktreePath: folder, untrackedOnly: true });
    return { chat, worktrees: await this.present(project, list) };
  }
}
