// メニューバーのメニューの行で選べること（純粋。Electron に依らない）。行の ID はこの形の JSON にして補助コマンドへ渡し、選ばれたら読み戻す
// （メニューを開いている間に次の指示が届いても、開いていたときの行の中身で動くように。ID の表を持たない）
import { z } from "zod";
import type { MenubarHelperEvent } from "@shared/notifications/menubarHelper";

const projectId = z.number().int().positive();

/** 補助コマンドの出来事（形は MenubarHelperEvent） */
const eventSchema = z.object({ type: z.literal("select"), id: z.string() }) satisfies z.ZodType<MenubarHelperEvent>;

const actionSchema = z.discriminatedUnion("kind", [
  /** そのチャットを開く */
  z.object({ kind: z.literal("openChat"), projectId, chatId: z.number().int().positive() }),
  /** ボードを開く（null は全プロジェクトのボード） */
  z.object({ kind: z.literal("board"), projectId: projectId.nullable() }),
  /** Kickoff のウィンドウを前に出す */
  z.object({ kind: z.literal("open") }),
  /** 新しいチャット（共通） */
  z.object({ kind: z.literal("newChat"), projectId }),
  /** 設定… */
  z.object({ kind: z.literal("settings") }),
  /** アップデートを確認…（新しい版の行も同じ。設定の「Kickoff について」を開いて確かめる） */
  z.object({ kind: z.literal("checkUpdates") }),
  /** Kickoff を終了 */
  z.object({ kind: z.literal("quit") }),
  /** ほかの機能が足した行（source = 足した機能の名前・id = その機能が付けた行の ID。選ばれたら、その機能の select に渡す） */
  z.object({ kind: z.literal("contributed"), source: z.string().min(1), id: z.string() }),
]);

export type MenubarAction = z.infer<typeof actionSchema>;

/** 行の ID（補助コマンドは中身を読まずにそのまま返す） */
export const menubarActionId = (action: MenubarAction): string => JSON.stringify(action);

/** 補助コマンドから届いた出来事を、選べることに読み戻す（形が違えば null） */
export function menubarActionOf(message: unknown): MenubarAction | null {
  const event = eventSchema.safeParse(message);
  if (!event.success) return null;
  try {
    const action = actionSchema.safeParse(JSON.parse(event.data.id));
    return action.success ? action.data : null;
  } catch {
    return null;
  }
}
