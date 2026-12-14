// 音を録る: マイクの入力の装置と、Mac の音のタップ（Core Audio のプロセスのタップ）を 1 つのまとめの装置に入れ、1 つの時計で左右に受け取る。
// 既定のマイクが替わった・装置が消えたときは、まとめの装置を作り直し、途切れた時間は 0 で埋める（時刻を Mac の時計に合わせたままにする）。
// 選んだアプリのプロセスが増減したときは、まとめの装置を作り直さずにタップの対象だけを差し替える（マイクの側を途切れさせないため）
import CoreAudio
import Foundation
import os

enum CaptureError: Error, CustomStringConvertible {
  case noMicrophone
  case noOutputDevice
  case tap(OSStatus)
  case aggregate(OSStatus)
  case start(OSStatus)

  var description: String {
    switch self {
    case .noMicrophone: return "no_microphone"
    case .noOutputDevice: return "no_output_device"
    case .tap(let s): return "tap_failed(\(s))"
    case .aggregate(let s): return "aggregate_failed(\(s))"
    case .start(let s): return "start_failed(\(s))"
    }
  }
}

/// 埋めた途切れ（長さはフレーム。どの理由か）
struct CaptureGap {
  let frames: Int
  let cause: String
}

final class Capture {
  /// 1 回で書けないほど大きな途切れは埋めない（眠っていたなどの、録音の時刻として埋める意味のない長さ）
  private static let maxGapSeconds = 30.0

  let ring = SampleRing(capacityFrames: 96_000 * 20)
  /// タップを使うか（Mac の音すべて・選んだアプリ）と、Mac の音すべてか。Mac の音が届かずにタップを外したら false
  private(set) var wantsTap: Bool
  let global: Bool
  private(set) var deviceRate: Double = 48_000
  private(set) var micDevice: AudioObjectID?
  private var aggregate = AudioObjectID(kAudioObjectUnknown)
  private var tap = AudioObjectID(kAudioObjectUnknown)
  private var tapUUID = UUID()
  private var ioProc: AudioDeviceIOProcID?
  private(set) var tapProcesses: [AudioObjectID] = []
  /// タップを入れた時刻（mach_absolute_time。0 = タップがない）。選んだアプリが後から動いたときは、動いているまとめの装置に足した時刻
  private var tapSinceHostTime: UInt64 = 0

  // 音の装置のスレッドが読む値（装置を動かす前に決め、動いている間はタップを足すときだけ変える）
  private var micBuffer: Int?
  private var tapBuffer: Int?
  /// タップを足したときに、タップの音が届く束の位置（子の装置の入力の束のすぐ後ろ）
  private var tapIndex: Int?
  // 音の装置のスレッドだけが書く値
  private var expectedSampleTime: Double = -1
  private var lastEndHostTime: UInt64 = 0
  /// 作り直したあとの初めの音で、ここからの途切れを 0 で埋める（0 = 埋めない）
  private var gapFromHostTime: UInt64 = 0
  private var gapCause = ""
  private let gapLock = OSAllocatedUnfairLock()
  private var gaps: [CaptureGap] = []
  /// 音が届いているかと、届かないときにどこで止まっているか
  let stats = CaptureStats()

  init(wantsTap: Bool, global: Bool) {
    self.wantsTap = wantsTap
    self.global = global
  }

  /// ログに出す様子（音が届いているか・装置の組み立て・落とした音）
  var summary: String { stats.summary(droppedFrames: ring.droppedFrames) }

  /// タップを入れてから、音が一度でも届いたか（タップを入れる前のマイクだけの音は数えない）
  var tapDeliversAudio: Bool { tapSinceHostTime != 0 && stats.lastAudioHostTime > tapSinceHostTime }

  /// 録り始める。選んだアプリが動いていなければタップなしでマイクだけを録り、動いたらタップを足す
  /// （空のタップを入れたまとめの装置は、対象のプロセスが現れるまで音を 1 つも渡さず、マイクも録れないため）
  func start(processes: [AudioObjectID]) throws {
    if wantsTap && (global || !processes.isEmpty) { try createTap(processes) }
    try createAggregate()
  }

  func stop() {
    destroyAggregate()
    destroyTap()
  }

  /// まとめの装置を作り直す（beforeStart は古い装置を止めたあと・新しい装置を動かす前に呼ぶ。たまった音を古い速さのまま読み切るため）
  func rebuild(cause: String, beforeStart: () -> Void) throws {
    destroyAggregate()
    beforeStart()
    try restartAggregate(gapFrom: lastEndHostTime, cause: cause)
  }

  /// タップを外し、マイクだけで録り直す。タップ入りのまとめの装置が音を 1 回も渡さないとき（同じまとめの装置のマイクも止まる）の守り。
  /// 待っていた間は、作り直したあとの初めの音で 0 で埋める（録音の時刻を Mac の時計に合わせたままにする）
  func dropTap(beforeStart: () -> Void) throws {
    destroyAggregate()
    // 埋め始めは、まだ埋めていない途切れの頭・最後に書けた音の終わり・（何も書けていなければ）装置を動かした時刻の順に選ぶ
    // （動いている装置にタップを足していたときは、それまでのマイクの音が書けているので、そこから先だけを埋める）
    let waitedFrom = gapFromHostTime != 0 ? gapFromHostTime : (lastEndHostTime != 0 ? lastEndHostTime : stats.builtHostTime)
    destroyTap()
    wantsTap = false
    beforeStart()
    try restartAggregate(gapFrom: waitedFrom, cause: "no_system_audio")
  }

  /// タップの対象のプロセスを差し替える。まとめの装置はそのまま（差し替えられなければ作り直す）。差し替えたら true
  func retarget(_ processes: [AudioObjectID], beforeRebuild: () -> Void) throws -> Bool {
    guard wantsTap, !global, processes != tapProcesses else { return true }
    if tap == kAudioObjectUnknown {
      // 初めて現れた: タップを作り、動いているまとめの装置に足す
      try createTap(processes)
      if attachTap() { return true }
      log("動いているまとめの装置にタップを足せないので作り直す")
    } else if let description = readTapDescription() {
      description.processes = processes
      // 属性の値は CATapDescription への参照（ポインタ 1 つ分）
      var value = Unmanaged.passUnretained(description)
      var address = propertyAddress(kAudioTapPropertyDescription)
      let status = AudioObjectSetPropertyData(tap, &address, 0, nil, UInt32(MemoryLayout<Unmanaged<CATapDescription>>.size), &value)
      if status == noErr {
        tapProcesses = processes
        return true
      }
      log("タップの対象を差し替えられないので作り直す: \(status)")
    }
    destroyAggregate()
    beforeRebuild()
    destroyTap()
    try createTap(processes)
    try restartAggregate(gapFrom: lastEndHostTime, cause: "tap_rebuilt")
    return false
  }

  /// まとめの装置を動かし直す。新しい装置の初めの音で、gapFrom（mach_absolute_time）からの途切れを cause として 0 で埋める
  private func restartAggregate(gapFrom: UInt64, cause: String) throws {
    gapFromHostTime = gapFrom
    gapCause = cause
    try createAggregate()
  }

  /// たまった途切れの記録を取り出す
  func takeGaps() -> [CaptureGap] {
    gapLock.lock()
    defer { gapLock.unlock() }
    let taken = gaps
    gaps.removeAll()
    return taken
  }

  /// 動いているまとめの装置にタップを足す（装置を止めないので、マイクの側は途切れない）
  private func attachTap() -> Bool {
    guard aggregate != kAudioObjectUnknown, let index = tapIndex else { return false }
    tapBuffer = index
    // 属性の値はタップの UUID の CFArray への参照（ポインタ 1 つ分）
    var list = Unmanaged.passRetained([tapUUID.uuidString] as CFArray)
    defer { list.release() }
    var address = propertyAddress(kAudioAggregateDevicePropertyTapList)
    let status = AudioObjectSetPropertyData(aggregate, &address, 0, nil, UInt32(MemoryLayout<Unmanaged<CFArray>>.size), &list)
    guard status == noErr else {
      tapBuffer = nil
      return false
    }
    // マイクと同じく、タップの時計のずれも補正させる
    for sub in readObjectList(aggregate, kAudioAggregateDevicePropertySubTapList) {
      var on: UInt32 = 1
      var drift = propertyAddress(kAudioSubTapPropertyDriftCompensation)
      AudioObjectSetPropertyData(sub, &drift, 0, nil, UInt32(MemoryLayout<UInt32>.size), &on)
    }
    return true
  }

  private func readTapDescription() -> CATapDescription? {
    var address = propertyAddress(kAudioTapPropertyDescription)
    var value: Unmanaged<CATapDescription>?
    var size = UInt32(MemoryLayout<Unmanaged<CATapDescription>?>.size)
    guard AudioObjectGetPropertyData(tap, &address, 0, nil, &size, &value) == noErr else { return nil }
    return value?.takeRetainedValue()
  }

  private func createTap(_ processes: [AudioObjectID]) throws {
    // マイクのほかに右へ録るのは 1 本（モノラルに混ぜる）。録音のコマンド自身は音を出さないので、除くプロセスはない
    let description = global ? CATapDescription(monoGlobalTapButExcludeProcesses: []) : CATapDescription(monoMixdownOfProcesses: processes)
    tapUUID = UUID()
    description.uuid = tapUUID
    description.muteBehavior = .unmuted
    description.isPrivate = true
    description.name = "Kickoff 会議の録音"
    var id = AudioObjectID(kAudioObjectUnknown)
    let status = AudioHardwareCreateProcessTap(description, &id)
    guard status == noErr else { throw CaptureError.tap(status) }
    tap = id
    tapProcesses = global ? [] : processes
    tapSinceHostTime = mach_absolute_time()
  }

  private func createAggregate() throws {
    let mic = defaultDevice(kAudioHardwarePropertyDefaultInputDevice)
    let micUID = mic.flatMap(deviceUID)
    var subDevices: [[String: Any]] = []
    var mainUID: String
    micBuffer = nil
    tapBuffer = nil
    tapIndex = nil
    if wantsTap {
      // タップの時計は出力の装置のものなので、出力の装置を時計の元にし、マイクはずれを補正させる（左右を 1 つの時計で受け取るため。マイクとタップを別々の装置で録ると、左右の始まりが秒の単位でずれる）
      guard let output = defaultDevice(kAudioHardwarePropertyDefaultSystemOutputDevice), let outputUID = deviceUID(output) else { throw CaptureError.noOutputDevice }
      mainUID = outputUID
      subDevices.append([kAudioSubDeviceUIDKey: outputUID])
      var index = inputChannels(output).count
      if let mic, let micUID {
        if micUID == outputUID {
          micBuffer = index > 0 ? 0 : nil
        } else {
          subDevices.append([kAudioSubDeviceUIDKey: micUID, kAudioSubDeviceDriftCompensationKey: true])
          let count = inputChannels(mic).count
          micBuffer = count > 0 ? index : nil
          index += count
        }
      }
      tapIndex = index
      if tap != kAudioObjectUnknown { tapBuffer = index }
    } else {
      guard mic != nil, let micUID else { throw CaptureError.noMicrophone }
      mainUID = micUID
      subDevices.append([kAudioSubDeviceUIDKey: micUID])
      micBuffer = 0
    }
    var description: [String: Any] = [
      kAudioAggregateDeviceNameKey: "Kickoff 会議の録音",
      kAudioAggregateDeviceUIDKey: "kickoff-recorder-" + UUID().uuidString,
      kAudioAggregateDeviceMainSubDeviceKey: mainUID,
      kAudioAggregateDeviceIsPrivateKey: true,
      kAudioAggregateDeviceIsStackedKey: false,
      kAudioAggregateDeviceSubDeviceListKey: subDevices,
    ]
    if tap != kAudioObjectUnknown {
      // 自動で始めない: true だと、どのアプリも音を出していない間はまとめの装置ごと（マイクも）動かず、
      // 録り始めに何も鳴っていない会議で 1 回も音が届かないため（false なら、無音の間はタップから 0 が届く）
      description[kAudioAggregateDeviceTapAutoStartKey] = false
      description[kAudioAggregateDeviceTapListKey] = [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: tapUUID.uuidString]]
    }
    var id = AudioObjectID(kAudioObjectUnknown)
    let status = AudioHardwareCreateAggregateDevice(description as CFDictionary, &id)
    guard status == noErr else { throw CaptureError.aggregate(status) }
    aggregate = id
    micDevice = micBuffer == nil ? nil : mic
    deviceRate = readProperty(id, kAudioDevicePropertyNominalSampleRate, Float64(48_000))
    expectedSampleTime = -1
    // 束の位置は子の装置の並びから決めるので、まとめの装置が実際に持つ束の並びと組み立てを残す（合わないと片方が録れない）
    let names = readObjectList(id, kAudioAggregateDevicePropertyActiveSubDeviceList).map(deviceName)
    stats.reset(composition: "時計の元 \(mainUID == micUID ? "マイク" : "出力") 子 \(names) 束 \(inputChannels(id)) マイクの束 \(micBuffer.map(String.init) ?? "なし") タップの束 \(tapBuffer.map(String.init) ?? "なし")")
    AudioDeviceCreateIOProcIDWithBlock(&ioProc, id, nil) { [unowned self] _, input, time, _, _ in
      self.receive(input, time)
    }
    stats.builtHostTime = mach_absolute_time()
    let started = AudioDeviceStart(id, ioProc)
    guard started == noErr else {
      destroyAggregate()
      throw CaptureError.start(started)
    }
  }

  private func destroyTap() {
    if tap != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tap) }
    tap = AudioObjectID(kAudioObjectUnknown)
    tapProcesses = []
    tapSinceHostTime = 0
  }

  private func destroyAggregate() {
    guard aggregate != kAudioObjectUnknown else { return }
    AudioDeviceStop(aggregate, ioProc)
    if let ioProc { AudioDeviceDestroyIOProcID(aggregate, ioProc) }
    AudioHardwareDestroyAggregateDevice(aggregate)
    aggregate = AudioObjectID(kAudioObjectUnknown)
    ioProc = nil
  }

  private func recordGap(_ frames: Int, _ cause: String) {
    gapLock.lock()
    gaps.append(CaptureGap(frames: frames, cause: cause))
    gapLock.unlock()
  }

  /// 音の装置のスレッド。左右を輪に書き、途切れは 0 で埋める
  private func receive(_ input: UnsafePointer<AudioBufferList>, _ time: UnsafePointer<AudioTimeStamp>) {
    let buffers = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
    stats.called(buffers)
    func channel(_ index: Int?) -> (UnsafePointer<Float>, Int, Int)? {
      guard let index, index < buffers.count, let data = buffers[index].mData, buffers[index].mNumberChannels > 0 else { return nil }
      let stride = Int(buffers[index].mNumberChannels)
      return (UnsafePointer(data.assumingMemoryBound(to: Float.self)), stride, Int(buffers[index].mDataByteSize) / (4 * stride))
    }
    let mic = channel(micBuffer)
    let app = channel(tapBuffer)
    let frames = min(mic?.2 ?? Int.max, app?.2 ?? Int.max)
    guard frames != Int.max, frames > 0 else {
      stats.unmatched += 1
      return
    }
    let stamp = time.pointee
    let hasHost = stamp.mFlags.contains(.hostTimeValid)
    if gapFromHostTime != 0, hasHost, stamp.mHostTime > gapFromHostTime {
      let seconds = Double(stamp.mHostTime - gapFromHostTime) / hostTicksPerSecond
      if seconds < Self.maxGapSeconds {
        let gap = Int(seconds * deviceRate)
        ring.writeSilence(frames: gap)
        recordGap(gap, gapCause)
      }
      gapFromHostTime = 0
    } else if expectedSampleTime >= 0, stamp.mFlags.contains(.sampleTimeValid), stamp.mSampleTime > expectedSampleTime + 1 {
      // 同じ装置のまま音が飛んだ（処理が遅れた・装置の都合）
      let gap = Int(stamp.mSampleTime - expectedSampleTime)
      if Double(gap) < Self.maxGapSeconds * deviceRate {
        ring.writeSilence(frames: gap)
        recordGap(gap, "skipped")
      }
    }
    expectedSampleTime = stamp.mSampleTime + Double(frames)
    if hasHost { lastEndHostTime = stamp.mHostTime + UInt64(Double(frames) / deviceRate * hostTicksPerSecond) }
    ring.write(mic: mic?.0, micStride: mic?.1 ?? 1, app: app?.0, appStride: app?.1 ?? 1, frames: frames)
    stats.wrote()
  }
}
