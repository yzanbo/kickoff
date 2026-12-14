// Core Audio の読み書きの補助（装置・プロセスの一覧・属性の見張り）
import AppKit
import CoreAudio
import Foundation

let systemObject = AudioObjectID(kAudioObjectSystemObject)

func propertyAddress(_ selector: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}

/// 決まった大きさの属性を読む（読めなければ fallback）
func readProperty<T: BitwiseCopyable>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ fallback: T, scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> T {
  var address = propertyAddress(selector, scope)
  var size = UInt32(MemoryLayout<T>.size)
  var value = fallback
  return AudioObjectGetPropertyData(object, &address, 0, nil, &size, &value) == noErr ? value : fallback
}

/// 文字の属性を読む（読めない・空なら nil）
func readString(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> String? {
  var address = propertyAddress(selector)
  var value: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  guard AudioObjectGetPropertyData(object, &address, 0, nil, &size, &value) == noErr, let text = value?.takeRetainedValue() as String?, !text.isEmpty else { return nil }
  return text
}

/// AudioObjectID の並びの属性を読む
func readObjectList(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> [AudioObjectID] {
  var address = propertyAddress(selector)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(object, &address, 0, nil, &size) == noErr, size > 0 else { return [] }
  var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(object, &address, 0, nil, &size, &ids) == noErr else { return [] }
  return ids
}

/// 既定の装置（なければ nil）
func defaultDevice(_ selector: AudioObjectPropertySelector) -> AudioObjectID? {
  let id: AudioObjectID = readProperty(systemObject, selector, AudioObjectID(kAudioObjectUnknown))
  return id == kAudioObjectUnknown ? nil : id
}

func deviceUID(_ device: AudioObjectID) -> String? { readString(device, kAudioDevicePropertyDeviceUID) }
func deviceName(_ device: AudioObjectID) -> String { readString(device, kAudioObjectPropertyName) ?? "名前のない装置" }

/// 装置の入力の束ごとのチャンネルの数（まとめの装置では、子の装置の入力の束がこの並びのまま続き、タップの束が最後に付く）
func inputChannels(_ device: AudioObjectID) -> [Int] {
  var address = propertyAddress(kAudioDevicePropertyStreamConfiguration, kAudioObjectPropertyScopeInput)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(device, &address, 0, nil, &size) == noErr, size > 0 else { return [] }
  let raw = UnsafeMutableRawPointer.allocate(byteCount: Int(size), alignment: MemoryLayout<AudioBufferList>.alignment)
  defer { raw.deallocate() }
  guard AudioObjectGetPropertyData(device, &address, 0, nil, &size, raw) == noErr else { return [] }
  let list = UnsafeMutableAudioBufferListPointer(raw.assumingMemoryBound(to: AudioBufferList.self))
  return list.map { Int($0.mNumberChannels) }
}

/// 音を扱うプロセス（Core Audio のプロセスの一覧。バンドル ID・マイクと出力を使っているかは許可なしで読める）
struct AudioProcess {
  let id: AudioObjectID
  let pid: pid_t
  let bundleID: String
  /// 実行ファイルのパス（読めなければ空）
  let path: String
  let usingInput: Bool
  let usingOutput: Bool
}

/// プロセスの実行ファイルのパス（読めなければ空）
private func executablePath(_ pid: pid_t) -> String {
  guard pid > 0 else { return "" }
  var buffer = [CChar](repeating: 0, count: Int(MAXPATHLEN) * 4)
  return proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 ? String(cString: buffer) : ""
}

func audioProcesses() -> [AudioProcess] {
  readObjectList(systemObject, kAudioHardwarePropertyProcessObjectList).map { id in
    let pid = readProperty(id, kAudioProcessPropertyPID, pid_t(-1))
    return AudioProcess(
      id: id,
      pid: pid,
      bundleID: readString(id, kAudioProcessPropertyBundleID) ?? "",
      path: executablePath(pid),
      usingInput: readProperty(id, kAudioProcessPropertyIsRunningInput, UInt32(0)) != 0,
      usingOutput: readProperty(id, kAudioProcessPropertyIsRunningOutput, UInt32(0)) != 0)
  }
}

/// アプリの .app の場所（動いているものと、入っているもの。同じアプリが 2 か所にあることもある）
private func appBundlePaths(_ app: String) -> [String] {
  let running = NSRunningApplication.runningApplications(withBundleIdentifier: app).compactMap { $0.bundleURL?.path }
  let installed = NSWorkspace.shared.urlForApplication(withBundleIdentifier: app).map { [$0.path] } ?? []
  return Array(Set(running + installed))
}

/// 選んだアプリのプロセスか。補助のプロセスは「アプリのバンドル ID.」で始まる ID を持つことが多いが、ブラウザの音を鳴らす補助のように
/// 別の ID のもの（Dia の音は company.thebrowser.browser.helper が鳴らす）もあるので、.app の中の実行ファイルもまとめる
private func belongsToApp(_ process: AudioProcess, _ app: String, bundlePaths: [String]) -> Bool {
  if process.bundleID == app || process.bundleID.hasPrefix(app + ".") { return true }
  return !process.path.isEmpty && bundlePaths.contains { process.path.hasPrefix($0 + "/") }
}

/// processes のうち、選んだアプリ（バンドル ID が id）のプロセス（補助のプロセスも含む）
func appAudioProcesses(_ id: String, from processes: [AudioProcess]) -> [AudioProcess] {
  let paths = appBundlePaths(id)
  return processes.filter { belongsToApp($0, id, bundlePaths: paths) }
}

/// 属性が変わったら queue で handler を呼ぶ（止めるときは戻り値で外す）
func observeProperty(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, queue: DispatchQueue, _ handler: @escaping () -> Void) -> () -> Void {
  var address = propertyAddress(selector)
  let block: AudioObjectPropertyListenerBlock = { _, _ in handler() }
  AudioObjectAddPropertyListenerBlock(object, &address, queue, block)
  return {
    var address = propertyAddress(selector)
    AudioObjectRemovePropertyListenerBlock(object, &address, queue, block)
  }
}

/// ホスト時刻（mach_absolute_time の単位）を秒にする
let hostTicksPerSecond: Double = {
  var info = mach_timebase_info_data_t()
  mach_timebase_info(&info)
  return 1e9 * Double(info.denom) / Double(info.numer)
}()
