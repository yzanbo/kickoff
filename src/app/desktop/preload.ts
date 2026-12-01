import { contextBridge, ipcRenderer, webUtils } from "electron";
import { createNativeApi } from "@/foundation/desktop/preload/nativeApi";
import { NATIVE_API } from "@/app/shared/ipc";

// 画面に出すネイティブ機能（window.kickoff）。中身と型は IPC の取り決めの表（src/app/shared/ipc.ts）から作る。
// デスクトップアプリでだけある（スマホのブラウザでは window.kickoff がない）。
// filePathOf は IPC を通さない（選んだ・落としたファイルの元の場所は、この画面のプロセスの中でしか分からない）
contextBridge.exposeInMainWorld("kickoff", { ...createNativeApi(ipcRenderer, NATIVE_API), filePathOf: (file: File) => webUtils.getPathForFile(file) });
