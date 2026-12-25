import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import type { FolderInspection } from "@shared/projects/types";
import { swapContributions } from "@/foundation/ui/points";
import { mount, run } from "@/foundation/ui/testing/render";
import { typeInto } from "@/foundation/ui/testing/typeInto";
import { CreateForm } from "./CreateForm";
import { ImportForm } from "./ImportForm";

const inspectionOf = (path: string): FolderInspection => ({
  path, exists: true, is_directory: true, is_git: path.startsWith("/repo"), git_root: path.startsWith("/repo") ? "/repo" : null, has_commits: true, branch: null, remote_url: null,
  dirty: false, empty: false, parent_tracked: false, suggested_name: path.split("/").at(-1) ?? "",
});
const FORM = { group: { value: null, onChange: () => {} }, onCancel: () => {}, onCreated: () => {} };

beforeEach(() => {
  onTestFinished(swapContributions([]));
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.startsWith("/api/workspace/inspect")) return Response.json(inspectionOf(new URL(url, "http://localhost").searchParams.get("path") ?? ""));
    if (url.endsWith("/api/project-groups")) return Response.json({ groups: [], ungrouped_position: null });
    return Response.json([]);
  });
});

// 入力が止まってから点検するので、待つ時間を進める
const inspected = () => run(() => vi.advanceTimersByTimeAsync(400));
const field = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll("label, .field")].find((el) => el.textContent?.includes(label))?.querySelector("input") ?? host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
// git の管理のボタン（始める・始めない）のどちらを選んでいるか
const radios = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[role="radio"]')];
const radio = (host: HTMLElement) => radios(host).map((r) => r.getAttribute("aria-checked") === "true");
const pickOther = (host: HTMLElement) => run(() => radios(host).find((r) => r.getAttribute("aria-checked") !== "true")!.click());

test("取り込む: 点検が届いたら名前を提案し、次の点検を待つ間も空にしない。手で変えたら、フォルダを変えても残す", async () => {
  const { host } = await mount(() => <ImportForm {...FORM} />);
  const [folder, name] = [field(host, "取り込むフォルダ"), field(host, "プロジェクト名")];
  await typeInto(folder, "/a/one");
  expect(name.value).toBe("");
  await inspected();
  expect(name.value).toBe("one");
  await typeInto(folder, "/a/two");
  expect(name.value).toBe("one");
  await inspected();
  expect(name.value).toBe("two");
  await typeInto(name, "手で");
  await typeInto(folder, "/a/three");
  await inspected();
  expect(name.value).toBe("手で");
});

test("取り込む: フォルダを変えたら、git の管理の選択を初めに戻す", async () => {
  const { host } = await mount(() => <ImportForm {...FORM} />);
  await typeInto(field(host, "取り込むフォルダ"), "/a/one");
  await inspected();
  const first = radio(host);
  await pickOther(host);
  expect(radio(host)).not.toEqual(first);
  await typeInto(field(host, "取り込むフォルダ"), "/a/two");
  await inspected();
  expect(radio(host)).toEqual(first);
});

test("新しく作る: フォルダ名は、手で変えるまで名前から提案する。空に直したら、空のままにする", async () => {
  const { host } = await mount(() => <CreateForm {...FORM} defaultParentDir="/p" initialName="My App" />);
  const [name, folder] = [field(host, "プロジェクト名"), field(host, "フォルダ名")];
  expect(folder.value).toBe("my-app");
  await typeInto(name, "Next One");
  expect(folder.value).toBe("next-one");
  await typeInto(folder, "");
  await typeInto(name, "Third");
  expect(folder.value).toBe("");
});

test("新しく作る: 保存先がリポジトリの中なら git の管理を始めない。手で選んだら、保存先を変えても残す", async () => {
  const { host } = await mount(() => <CreateForm {...FORM} defaultParentDir="/p" />);
  await inspected();
  const starts = radio(host);
  await typeInto(field(host, "保存先"), "/repo/in");
  await inspected();
  expect(radio(host)).toEqual(starts.map((on) => !on));
  await typeInto(field(host, "保存先"), "/p");
  await inspected();
  expect(radio(host)).toEqual(starts);
  await pickOther(host);
  const picked = radio(host);
  await typeInto(field(host, "保存先"), "/q");
  await inspected();
  expect(radio(host)).toEqual(picked);
});
