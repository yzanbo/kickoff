// この Mac のアプリの API のうち、機能と土台の部品が使う小さなもの（window.kickoff はブラウザ（スマホ・ほかのブラウザ）で開いた画面にはない）
import { fitWindowTitle, type LeaveFinish, type LeaveReply, type LeaveRequest, type LeaveScope } from "@shared/foundation/ipc";

/** この Mac のアプリの中か */
export const inDesktopApp = (): boolean => typeof window !== "undefined" && window.kickoff !== undefined;

/** 選んだ・落とした・貼ったファイルの元の絶対パス（Mac のアプリの外・ディスクのファイルでなければ null。preload の webUtils で、画面のプロセスの中でしか分からない） */
export const filePathOf = (file: File): string | null => window.kickoff?.filePathOf(file) || null;

/** 別ウィンドウ: 閉じるよう頼まれたら（ウィンドウの閉じるボタン・⌘W。メインプロセスが止めて知らせる）handler を呼ぶ。やめるときは返り値を呼ぶ */
export const onCloseRequested = (handler: () => void): (() => void) | undefined => window.kickoff?.windows.onCloseRequested(handler);

/** 別ウィンドウ: ✕ を押したのと同じに閉じる（閉じ方を聞く種類は聞く。メインのウィンドウ・ブラウザで開いた画面では何もしない） */
export const requestWindowClose = (): void => void window.kickoff?.windows.requestClose();

/** 別ウィンドウ: ほかのアプリのウィンドウより前に固定する・外す（ブラウザで開いた画面では何もしない） */
export const setPopoutOnTop = (on: boolean): void => void window.kickoff?.windows.setAlwaysOnTop(on);

/** 別ウィンドウ: ウィンドウの名前（macOS の見出し・ウィンドウの一覧）を変える（ブラウザで開いた画面では何もしない） */
export const setPopoutTitle = (title: string): void => void window.kickoff?.windows.setTitle(fitWindowTitle(title));

/** 別ウィンドウ: いま見せているものの見分けを届ける（focusShowing が引く。ブラウザで開いた画面では何もしない） */
export const setShowing = (key: string | null): void => void window.kickoff?.windows.setShowing(key);

/** key のものを見せている別ウィンドウを前に出し、その route を返す（なければ null。ブラウザで開いた画面では undefined） */
export const focusShowing = (key: string): Promise<string | null> | undefined => window.kickoff?.windows.focusShowing(key);

/** ウィンドウをまたぐ書きかけの確かめの頼みを受ける（メインから。やめるときは返り値を呼ぶ） */
export const onLeaveRequest = (handler: (window: number, id: number, request: LeaveRequest) => void): (() => void) | undefined => window.kickoff?.leave.onRequest(handler);

/** ほかのウィンドウで開いている、作業場所（root）の paths の中の書きかけのあるファイル（ブラウザで開いた画面では null） */
export const dirtyFileElsewhere = (root: string, paths: string[]): Promise<string | null> => window.kickoff?.leave.dirtyFile(root, paths) ?? Promise.resolve(null);

/** 全部のウィンドウの、範囲の中の書きかけを先に確かめてもらう（進んでよければ終えるときに渡す番号、やめたら null。ブラウザで開いた画面では undefined） */
export const prepareLeaveEverywhere = (scope: LeaveScope, action: string): Promise<number | null> | undefined => window.kickoff?.leave.prepare(scope, action);

/** 先に確かめたものの仕事を終える */
export const finishLeaveEverywhere = async (id: number, how: LeaveFinish): Promise<void> => window.kickoff?.leave.finish(id, how);

/** 書きかけの確かめの頼みに返事をする */
export const replyLeave = (id: number, reply: LeaveReply): void => window.kickoff?.leave.reply(id, reply);
