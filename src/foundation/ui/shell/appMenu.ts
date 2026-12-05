// アプリのメニュー（Mac のメニューバー）の、画面の操作を呼ぶ項目。機能が contributes.ts で appMenuItems に出し、殻（AppShell）が startAppMenu で
// 名前（キーの登録の一覧の項目の名前）といまのキーをメインに渡し（キーを変えたら渡し直す）、メインから onRun が届いたら走らせる。
// 画面が先にキーを受けるので、メニューのキーが効くのは画面・ページが使わなかったときだけ（Kickoff のブラウザのページの中で押した ⌘R など）。
// 開発者ツール（DEVTOOLS_MENU_ID）はメインが自分で開き、ブラウザのページにピントがあるときだけここに届く（foundation/desktop/app/appMenu.ts）
import type { AppMenuItemSpec, AppMenuPlace } from "@shared/foundation/ipc";
import { commands, currentKeysOf, menuAcceleratorOf, readKeyOverrides, runCommand, subscribeKeyOverrides, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import { definePoint } from "@/foundation/ui/points";

export interface AppMenuItem {
  /** キーの登録の一覧の id（メニューの名前といまのキーは、その項目から読む） */
  id: string;
  /** 置くメニュー（決まった項目より上） */
  place: AppMenuPlace;
  /** 同じメニューの中の並び（小さいほど上） */
  order: number;
  /** メニューから走らせる（その場所だけで効くキーの項目のように、殻が走らせない項目。省けばコマンドの run） */
  run?(): void;
}

/** アプリのメニューの画面の操作（key は id、order で並べる） */
export const appMenuItems = definePoint<AppMenuItem>("appMenuItems", { key: (i) => i.id, order: (a, b) => a.order - b.order });

/** メインに渡す項目（名前といまのキーのメニューの書き方。一覧にない id は渡さない。メニューで受けられないキーは省く） */
export function appMenuSpecs(items: readonly AppMenuItem[], entries: readonly KeyEntry[], overrides: KeyOverrides): AppMenuItemSpec[] {
  return items.flatMap(({ id, place }) => {
    const entry = entries.find((e) => e.id === id);
    if (!entry) return [];
    const accelerators = currentKeysOf(entry, overrides).flatMap((combo) => menuAcceleratorOf(combo) ?? []);
    return [{ id, place, label: entry.title, accelerators: [...new Set(accelerators)] }];
  });
}

/** メインから届いた項目を走らせる（項目の run か、キーの登録の一覧のコマンドの run） */
export function runAppMenuItem(id: string): void {
  const item = appMenuItems.items().find((i) => i.id === id);
  if (item?.run) item.run();
  else runCommand(id);
}

/**
 * 殻が 1 回（どのウィンドウも同じものを渡し、メインは同じ中身なら作り直さない）: 画面の操作の項目をメインに渡し、キーを変えたら渡し直す。
 * メインから届いた項目を走らせる（メインはピントのあるウィンドウにだけ送る）。Mac のアプリの外では何もしない。やめるときは返り値を呼ぶ
 */
export function startAppMenu(): () => void {
  const api = window.kickoff?.appMenu;
  if (!api) return () => {};
  const send = () => api.setItems(appMenuSpecs(appMenuItems.items(), commands.items(), readKeyOverrides()));
  send();
  const offs = [subscribeKeyOverrides(send), api.onRun(runAppMenuItem)];
  return () => {
    for (const off of offs) off();
  };
}
