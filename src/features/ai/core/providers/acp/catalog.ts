import type { ModelOption, SlashCommandOption } from "@shared/ai/types";
import { EFFORT_LEVELS, type EffortLevel } from "@shared/settings/types";
import type { AvailableCommand, SessionConfigOption } from "./protocol";

/**
 * ACP のエージェントが答えた・知らせたモデルの一覧（設定の選択肢 configOptions）と / のコマンド（available_commands_update）を、
 * Kickoff の形にして覚える。どちらも ACP に一覧を聞くメソッドがないので、会話を開いたときに届いたものを使い、まだ何も届いていなければ 1 回だけ確かめる
 */

const isEffort = (value: string): value is EffortLevel => (EFFORT_LEVELS as readonly string[]).includes(value);

/** 選べる値と名前（グループの中も） */
export function choicesOf(option: SessionConfigOption): { value: string; name: string; description?: string | null }[] {
  return (option.options ?? []).flatMap((o) => ("value" in o ? [o] : o.options));
}

/** その種類の選ぶ項目（model・thought_level。なければ null） */
export const selectOf = (options: SessionConfigOption[], category: string): SessionConfigOption | null => options.find((o) => o.category === category && o.type === "select") ?? null;

/**
 * チャット欄のモデルの一覧: model の項目の値ごとに、考える深さ（thought_level）の値のうち Kickoff の深さにあるもの（max は持たない。送るときに xhigh に直す）。
 * 既定（default_effort・is_default）は、会話を開いたばかりの答えのいまの値（Kickoff が選ぶ前）。モードは Kickoff の守りが決めるので Auto mode も選べる
 */
export function modelOptionsOf(options: SessionConfigOption[]): ModelOption[] {
  const model = selectOf(options, "model");
  if (!model) return [];
  const thought = selectOf(options, "thought_level");
  const efforts = thought ? choicesOf(thought).map((c) => c.value).filter(isEffort) : [];
  const defaultEffort = typeof thought?.currentValue === "string" && isEffort(thought.currentValue) ? thought.currentValue : null;
  return choicesOf(model).map((c) => ({
    value: c.value,
    label: c.name || c.value,
    description: c.description ?? "",
    efforts,
    ...(defaultEffort ? { default_effort: defaultEffort } : {}),
    supports_auto_mode: true,
    supports_fast_mode: false,
    ...(model.currentValue === c.value ? { is_default: true } : {}),
  }));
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

/** 確かめの答え（一時フォルダで開いた会話の設定の選択肢と、届いたコマンド） */
export interface CatalogProbe {
  configOptions: SessionConfigOption[];
  commands: AvailableCommand[] | null;
}

/**
 * 届いたモデルの一覧とコマンドの覚え（メモリだけ）。設定の選択肢は会話を開いたばかりの答え（Kickoff が選ぶ前の既定が入っている）だけを覚える。
 * コマンドは作業フォルダごと（作業場所の決まりのファイルでコマンドが増える CLI のため。その作業フォルダでまだ届いていなければ、最後に届いたもの）
 */
export class AcpCatalog {
  private configOptions: SessionConfigOption[] | null = null;
  private readonly commandsByCwd = new Map<string, AvailableCommand[]>();
  private lastCommands: AvailableCommand[] | null = null;
  private inflight: Promise<void> | null = null;
  private failedAt: number | null = null;

  constructor(
    /** 何も届いていないときの確かめ（一時フォルダで会話を開いて閉じる） */
    private readonly probe: () => Promise<CatalogProbe>,
    private readonly now: () => number = Date.now,
  ) {}

  /** 会話を開いたばかりの答えの設定の選択肢（空なら覚えない） */
  noteConfig(options: SessionConfigOption[] | null | undefined): void {
    if (options && options.length > 0) this.configOptions = options;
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

  async models(): Promise<ModelOption[]> {
    if (!this.configOptions) await this.ensure();
    return modelOptionsOf(this.configOptions ?? []);
  }

  async commands(cwd: string): Promise<SlashCommandOption[]> {
    if (!this.commandsByCwd.has(cwd) && !this.lastCommands) await this.ensure();
    return commandOptionsOf(this.commandsByCwd.get(cwd) ?? this.lastCommands ?? []);
  }

  /** まだ何も届いていなければ 1 回だけ確かめる（同時に頼まれたら相乗り。失敗したらしばらく確かめ直さない） */
  private ensure(): Promise<void> {
    if (this.failedAt !== null && this.now() - this.failedAt < PROBE_RETRY_MS) return Promise.resolve();
    this.inflight ??= this.probe()
      .then(
        (found) => {
          this.noteConfig(found.configOptions);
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
