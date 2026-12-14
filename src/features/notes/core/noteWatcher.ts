// ノートのフォルダを見張り、Kickoff の外（Finder・Obsidian・エディタ）での変更も SSE の notes で知らせる。
// プロジェクトごとに 1 つ、一覧・中身を読まれたときに見張り始める（フォルダがまだなければ、作られて読まれたときに始める）
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import { DirWatcher, changedPath } from "@/foundation/core/watch/dirWatcher";

export { changedPath };

export class NoteWatcher {
  private readonly watcher: DirWatcher<number>;

  constructor(onChange: (projectId: number, file: string | null) => void) {
    // 隠しファイルは知らせない（.DS_Store・.git の中は外のアプリがよく書くので、そのたびに一覧を読み直させない）
    this.watcher = new DirWatcher<number>({
      recursive: true,
      ignore: isHiddenNotePath,
      onChange: (projectId, files) => onChange(projectId, changedPath(files)),
    });
  }

  /** プロジェクトのノートのフォルダを見張る（もう見張っていれば何もしない。フォルダが変わったら見張り直す） */
  watch(projectId: number, dir: string): void {
    this.watcher.watch(projectId, dir);
  }

  /** プロジェクトの見張りをやめる */
  stop(projectId: number): void {
    this.watcher.stop(projectId);
  }

  /** すべての見張りをやめる（終わるとき） */
  close(): void {
    this.watcher.close();
  }
}
