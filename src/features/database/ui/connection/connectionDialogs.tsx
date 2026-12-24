// DB の接続を足す・直す・写す・取り込むダイアログを開く（ツールパネルの DB と全 DB が、同じものを開く）。
// 画面の中でなく殻に出す（openDialog）。DB の画面は、ほかのプロジェクトへ移ると外れるので、中に描くと書きかけごと消える
import type { ComponentProps } from "react";
import { openDialog } from "@/foundation/ui/kit/openDialog";
import { ConnectionDialog } from "./ConnectionDialog";
import { CopyConnectionDialog } from "./CopyConnectionDialog";
import { ImportConnectionDialog } from "./ImportConnectionDialog";

/** 接続を登録・編集する（connection が null なら新しく作る） */
export const openConnectionDialog = (options: Omit<ComponentProps<typeof ConnectionDialog>, "onClose">): void => openDialog((close) => <ConnectionDialog {...options} onClose={close} />);

/** ほかのプロジェクトの接続を写す */
export const openCopyConnectionDialog = (options: Omit<ComponentProps<typeof CopyConnectionDialog>, "onClose">): void => openDialog((close) => <CopyConnectionDialog {...options} onClose={close} />);

/** プロジェクトから接続を取り込む */
export const openImportConnectionDialog = (options: Omit<ComponentProps<typeof ImportConnectionDialog>, "onClose">): void => openDialog((close) => <ImportConnectionDialog {...options} onClose={close} />);
