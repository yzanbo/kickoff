import type { ModelOption, SlashCommandOption } from "@shared/ai/types";
import { withTimeout } from "@shared/foundation/time";
import type { EffortLevel } from "@shared/settings/types";
import { isEffortLevel } from "@shared/ai/effort";
import type { AvailableCommand, SessionConfigOption, SetConfigOptionResponse } from "./protocol";

/**
 * ACP のエージェントが答えた・知らせたモデルの一覧（設定の選択肢 configOptions）と / のコマンド（available_commands_update）を、
 * Kickoff の形にして覚える。どちらも ACP に一覧を聞くメソッドがないので、会話を開いたときに届いたものを使い、
 * まだ何も届いていない・モデルごとの考える深さが揃っていないときは一時フォルダで 1 回だけ確かめる
 */

/** あるモデルを選んだときに選べる考える深さと既定の深さ */
export interface ModelThought {
  efforts: EffortLevel[];
  defaultEffort: EffortLevel | null;
}

/** モデルごとの考える深さを問い合わせるための最小の RPC */
interface ConfigOptionRequester {
  request<T = unknown>(method: string, params?: unknown): Promise<T>;
}

/** 選べる値と名前（グループの中も） */
export function choicesOf(option: SessionConfigOption): { value: string; name: string; description?: string | null }[] {
  return (option.options ?? []).flatMap((o) => ("value" in o ? [o] : o.options));
}

/** その種類の選ぶ項目（model・thought_level。なければ null） */
export const selectOf = (options: SessionConfigOption[], category: string): SessionConfigOption | null => options.find((o) => o.category === category && o.type === "select") ?? null;

/** 設定の選択肢から、いま選ばれているモデルの考える深さ（thought_level）を読む（なければ深さなし） */
function thoughtOf(options: SessionConfigOption[]): ModelThought {
  const thought = selectOf(options, "thought_level");
  const efforts = thought ? choicesOf(thought).map((c) => c.value).filter(isEffortLevel) : [];
  const defaultEffort = typeof thought?.currentValue === "string" && isEffortLevel(thought.currentValue) ? thought.currentValue : null;
  return { efforts, defaultEffort };
}

/**
 * 設定の選択肢からモデルごとの考える深さを 1 件記録する（空配列は返さないエージェントのダミー応答として無視する）。
 * expectedModel は model 項目が含まれない応答の補完にのみ使い、model.currentValue があればそちらを優先する。
 * preserveDefault が true のときは、既に覚えている既定の深さが新しい選択肢に含まれていれば維持する（実行中の手動変更で既定を汚さないため）
 */
export function recordModelThought(
  target: Map<string, ModelThought>,
  options: SessionConfigOption[] | null | undefined,
  expectedModel?: string,
  opts: { preserveDefault?: boolean } = {},
): void {
  if (!options || options.length === 0) return;
  const model = selectOf(options, "model");
  const id = typeof model?.currentValue === "string" && model.currentValue !== "" ? model.currentValue : !model ? expectedModel : undefined;
  if (!id) return;
  const next = thoughtOf(options);
  const existing = opts.preserveDefault ? target.get(id) : undefined;
  const defaultEffort =
    existing?.defaultEffort && next.efforts.includes(existing.defaultEffort) ? existing.defaultEffort : next.defaultEffort;
  target.set(id, { efforts: next.efforts, defaultEffort });
}

/** 確かめの会話で 1 モデルごとの切り替えを待つ上限（応答が返らないエージェントで一覧取得が止まらないように） */
const MODEL_PROBE_TIMEOUT_MS = 5_000;

/**
 * 確かめの会話で、既定以外の各モデルへ順に `session/set_config_option` してモデルごとの考える深さを集める。
 * 応答の `configOptions` が空・失敗・時間切れのモデルは無視して次へ進む（通知 `config_option_update` 側で届いていればそれが残る）
 */
export async function probeModelThoughts(
  rpc: ConfigOptionRequester,
  sessionId: string,
  configOptions: SessionConfigOption[],
  thoughtsByModel: Map<string, ModelThought>,
): Promise<void> {
  recordModelThought(thoughtsByModel, configOptions);
  const model = selectOf(configOptions, "model");
  if (!model) return;
  for (const choice of choicesOf(model)) {
    if (thoughtsByModel.has(choice.value)) continue;
    const res = await withTimeout(
      rpc.request<SetConfigOptionResponse>("session/set_config_option", { sessionId, configId: model.id, value: choice.value }),
      MODEL_PROBE_TIMEOUT_MS,
      "",
    ).catch(() => null);
    if (res?.configOptions && res.configOptions.length > 0) {
      recordModelThought(thoughtsByModel, res.configOptions, choice.value);
    }
  }
}

/**
 * チャット欄のモデルの一覧: model の項目の値ごとに、そのモデルで選べる考える深さ（thoughtsByModel があれば優先、なければ options の既定モデルの値）を付ける。
 * 既定（default_effort・is_default）は、会話を開いたばかりの答えのいまの値（Kickoff が選ぶ前）。モードは Kickoff の守りが決めるので Auto mode も選べる
 */
export function modelOptionsOf(options: SessionConfigOption[], thoughtsByModel?: ReadonlyMap<string, ModelThought>): ModelOption[] {
  const model = selectOf(options, "model");
  if (!model) return [];
  const fallback = thoughtOf(options);
  return choicesOf(model).map((c) => {
    const { efforts, defaultEffort } = thoughtsByModel?.get(c.value) ?? fallback;
    return {
      value: c.value,
      label: c.name || c.value,
      description: c.description ?? "",
      efforts,
      ...(defaultEffort ? { default_effort: defaultEffort } : {}),
      supports_auto_mode: true,
      supports_fast_mode: false,
      ...(model.currentValue === c.value ? { is_default: true } : {}),
    };
  });
}

/** / のコマンドの候補（名前の順。引数のヒントは ACP の input.hint） */
export function commandOptionsOf(commands: AvailableCommand[]): SlashCommandOption[] {
  return commands
    .filter((c) => typeof c.name === "string" && c.name.trim() !== "")
    .map((c) => ({ name: c.name, description: c.description ?? "", argument_hint: c.input?.hint ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** 確かめに失敗したあと、確かめ直さない長さ（一覧は画面を開くたびに読まれるので、ログインしていない間に続けて起動しない） */
const PROBE_RETRY_MS = 5 * 60_000;

/** 確かめの答え（一時フォルダで開いた会話の設定の選択肢・モデルごとの考える深さ・届いたコマンド） */
export interface CatalogProbe {
  configOptions: SessionConfigOption[];
  thoughtsByModel?: ReadonlyMap<string, ModelThought>;
  commands: AvailableCommand[] | null;
}

/**
 * 届いたモデルの一覧とコマンドの覚え（メモリだけ）。設定の選択肢は会話を開いたばかりの答え（Kickoff が選ぶ前の既定が入っている）だけを覚える。
 * モデルごとの考える深さは thoughtsByModel に別管理し、未確認のモデルがあれば確かめの会話で補う。
 * コマンドは作業フォルダごと（作業場所の決まりのファイルでコマンドが増える CLI のため。その作業フォルダでまだ届いていなければ、最後に届いたもの）
 */
export class AcpCatalog {
  private configOptions: SessionConfigOption[] | null = null;
  private readonly thoughtsByModel = new Map<string, ModelThought>();
  /** 一覧にある全モデルの考える深さを確かめ終えたか（返さないエージェントで何度も起動しないため） */
  private probedModels = false;
  private readonly commandsByCwd = new Map<string, AvailableCommand[]>();
  private lastCommands: AvailableCommand[] | null = null;
  private inflight: Promise<void> | null = null;
  private failedAt: number | null = null;

  constructor(
    /** 何も届いていない・モデルごとの深さが未確認のときの確かめ（一時フォルダで会話を開いて閉じる） */
    private readonly probe: () => Promise<CatalogProbe>,
    private readonly now: () => number = Date.now,
  ) {}

  private modelIds(): string[] {
    const model = this.configOptions ? selectOf(this.configOptions, "model") : null;
    return model ? choicesOf(model).map((c) => c.value) : [];
  }

  /** モデル一覧が未取得か、未確認のモデルが残っていて確かめがまだ済んでいないか */
  private needsModelProbe(): boolean {
    if (!this.configOptions) return true;
    if (this.probedModels) return false;
    return this.modelIds().some((id) => !this.thoughtsByModel.has(id));
  }

  /** 会話を開いたばかりの答えの設定の選択肢（空なら覚えない。新しいモデルが増えていれば再確認対象に戻す） */
  noteConfig(options: SessionConfigOption[] | null | undefined): void {
    if (!options || options.length === 0) return;
    const prevIds = new Set(this.modelIds());
    this.configOptions = options;
    recordModelThought(this.thoughtsByModel, options);
    if (this.modelIds().some((id) => !prevIds.has(id))) this.probedModels = false;
  }

  /** 実行中のモデル切り替え応答や `config_option_update` からモデルごとの考える深さを覚える（既定のモデル一覧は上書きしない） */
  noteConfigUpdate(options: SessionConfigOption[] | null | undefined, expectedModel?: string): void {
    recordModelThought(this.thoughtsByModel, options, expectedModel, { preserveDefault: true });
  }

  /** その作業フォルダで届いたコマンド */
  noteCommands(cwd: string, commands: AvailableCommand[]): void {
    this.commandsByCwd.set(cwd, commands);
    this.lastCommands = commands;
  }

  /** その作業フォルダのコマンドの名前（届いていなければ最後に届いたもの。何もなければ空） */
  commandNames(cwd: string): string[] {
    return (this.commandsByCwd.get(cwd) ?? this.lastCommands ?? []).map((c) => c.name);
  }

  /** 覚えているモデル ID の一覧（session/resume で選択肢が空のときの補完に使う） */
  knownModelIds(): string[] {
    return this.modelIds();
  }

  async models(): Promise<ModelOption[]> {
    if (this.needsModelProbe()) await this.ensure();
    return modelOptionsOf(this.configOptions ?? [], this.thoughtsByModel);
  }

  async commands(cwd: string): Promise<SlashCommandOption[]> {
    if (!this.commandsByCwd.has(cwd) && !this.lastCommands) await this.ensure();
    return commandOptionsOf(this.commandsByCwd.get(cwd) ?? this.lastCommands ?? []);
  }

  /** まだ揃っていなければ 1 回だけ確かめる（同時に頼まれたら相乗り。失敗したらしばらく確かめ直さない） */
  private ensure(): Promise<void> {
    if (this.failedAt !== null && this.now() - this.failedAt < PROBE_RETRY_MS) return Promise.resolve();
    this.inflight ??= this.probe()
      .then(
        (found) => {
          this.noteConfig(found.configOptions);
          if (found.thoughtsByModel) {
            for (const [id, thought] of found.thoughtsByModel) this.thoughtsByModel.set(id, thought);
          }
          if (this.configOptions) this.probedModels = true;
          // 確かめの作業フォルダ（一時フォルダ）のコマンドは、どの作業フォルダでもまだ届いていないときの代わりにだけ使う
          if (found.commands && !this.lastCommands) this.lastCommands = found.commands;
          this.failedAt = this.configOptions ? null : this.now();
        },
        () => {
          this.failedAt = this.now();
        },
      )
      .finally(() => (this.inflight = null));
    return this.inflight;
  }
}
