/// <reference types="vite/client" />
import type { NativeApi } from "@shared/foundation/ipc";

declare global {
  interface Window {
    /** デスクトップアプリでのみ存在するネイティブ機能（preload が IPC の取り決め shared/ipc から作る） */
    kickoff?: NativeApi & {
      /** 選んだ・落としたファイルの元の場所（ディスクのファイルでなければ空文字。preload が webUtils で解く） */
      filePathOf(file: File): string;
    };
  }
}

// Electron の <webview>（埋め込みブラウザ）を JSX で使えるようにする
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string;
        partition?: string;
        ref?: React.Ref<import("electron").WebviewTag | null>;
      };
    }
  }
}

export {};
