import ExpoModulesCore
import AVFoundation
import CoreImage
import CoreText
import Foundation
import ImageIO
import Speech
import Translation
import UIKit

public final class VeyrnoxEditorMediaModule: Module {
  private var colorPickerSession: EditorColorPickerSession?

  public func definition() -> ModuleDefinition {
    Name("VeyrnoxEditorMedia")
    Events("progress")

    AsyncFunction("capabilities") { (promise: Promise) in
      EditorMediaWorker.shared.capabilities(promise)
    }
    AsyncFunction("setOwner") { (account: String?, clientOwner: String, clientEpoch: Int, promise: Promise) in
      EditorMediaWorker.shared.setOwner(account, clientOwner: clientOwner, clientEpoch: clientEpoch,
        promise: promise)
    }
    AsyncFunction("setProjectGeneration") { (account: String, project: String, generation: Int, promise: Promise) in
      EditorMediaWorker.shared.setProjectGeneration(account, project: project, generation: generation, promise: promise)
    }
    AsyncFunction("inspect") { (account: String, project: String, owner: String, token: String,
                                 uri: String, promise: Promise) in
      EditorMediaWorker.shared.inspect(account, project, owner, token, uri: uri, promise: promise,
        progress: self.progress(account, project, owner, token))
    }
    AsyncFunction("sampleFrames") { (account: String, project: String, owner: String, token: String,
                                      request: SampleFramesRequest, promise: Promise) in
      EditorMediaWorker.shared.sampleFrames(account, project, owner, token, request: request, promise: promise,
        progress: self.progress(account, project, owner, token))
    }
    AsyncFunction("decodePcm") { (account: String, project: String, owner: String, token: String,
                                  request: DecodePcmRequest, promise: Promise) in
      EditorMediaWorker.shared.decodePcm(account, project, owner, token, request: request, promise: promise,
        progress: self.progress(account, project, owner, token))
    }
    AsyncFunction("mixAudio") { (account: String, project: String, owner: String, token: String,
                                  mixJSON: String, sources: [String: String], frames: Int, fps: Int,
                                  promise: Promise) in
      EditorMediaWorker.shared.mixAudio(account, project, owner, token, mixJSON: mixJSON,
        sources: sources, frames: frames, fps: fps, promise: promise,
        progress: self.progress(account, project, owner, token))
    }
    AsyncFunction("beginEncode") { (account: String, project: String, owner: String, token: String,
                                     request: BeginEncodeRequest, promise: Promise) in
      EditorMediaWorker.shared.beginEncode(account, project, owner, token, request: request, promise: promise,
        progress: self.progress(account, project, owner, token))
    }
    AsyncFunction("appendFrameBatch") { (account: String, project: String, owner: String, token: String,
                                          sessionId: String, frames: [FrameRecord], promise: Promise) in
      EditorMediaWorker.shared.appendFrameBatch(account, project, owner, token, sessionId: sessionId,
        frames: frames, promise: promise, progress: self.progress(account, project, owner, token))
    }
    AsyncFunction("finishEncode") { (account: String, project: String, owner: String, token: String,
                                      sessionId: String, audioArtifactId: String?, promise: Promise) in
      EditorMediaWorker.shared.finishEncode(account, project, owner, token, sessionId: sessionId,
        audioArtifactId: audioArtifactId, promise: promise, progress: self.progress(account, project, owner, token))
    }
    Function("cancel") { (account: String, project: String, owner: String, token: String) in
      EditorMediaWorker.shared.cancel(account, project, owner, token)
    }
    AsyncFunction("cancelProject") { (account: String, project: String, promise: Promise) in
      EditorMediaWorker.shared.cancelProject(account, project, promise: promise)
    }
    AsyncFunction("release") { (account: String, project: String, artifactId: String, promise: Promise) in
      EditorMediaWorker.shared.release(account, project, artifactId: artifactId, promise: promise)
    }
    AsyncFunction("pickColor") { (initialHex: String, promise: Promise) in
      DispatchQueue.main.async { [weak self] in
        guard let self else { promise.resolve(nil); return }
        self.presentColorPicker(initialHex, promise: promise)
      }
    }
    // Keeps the screen on while a video is made, because the app stops when the phone locks.
    AsyncFunction("keepAwake") { (on: Bool, promise: Promise) in
      DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on; promise.resolve(nil) }
    }
    OnDestroy { DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false } }
    AsyncFunction("share") { (uri: String, mimeType: String, promise: Promise) in
      DispatchQueue.main.async { [weak self] in
        guard let self, let presenter = self.appContext?.utilities?.currentViewController(),
              let file = URL(string: uri), file.isFileURL,
              FileManager.default.fileExists(atPath: file.path) else {
          promise.resolve(["ok": false, "code": "share-unavailable"])
          return
        }
        let controller = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        if let popover = controller.popoverPresentationController {
          popover.sourceView = presenter.view
          popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY,
                                      width: 1, height: 1)
          popover.permittedArrowDirections = []
        }
        controller.completionWithItemsHandler = { _, completed, _, error in
          if let error {
            promise.resolve(["ok": false, "code": "share-failed", "message": error.localizedDescription])
          } else {
            promise.resolve(["ok": true, "completed": completed])
          }
        }
        presenter.present(controller, animated: true)
      }
    }
  }

  private func presentColorPicker(_ initialHex: String, promise: Promise) {
    if let existing = colorPickerSession {
      guard existing.controller.presentingViewController == nil else { promise.resolve(nil); return }
      existing.cancel()
    }
    guard let presenter = appContext?.utilities?.currentViewController() else { promise.resolve(nil); return }
    let session = EditorColorPickerSession(initialHex: initialHex, promise: promise) { [weak self] in self?.colorPickerSession = nil }
    colorPickerSession = session
    session.controller.modalPresentationStyle = .pageSheet
    session.controller.presentationController?.delegate = session
    presenter.present(session.controller, animated: true) { session.controller.presentationController?.delegate = session }
  }

  private func progress(_ account: String, _ project: String, _ owner: String, _ token: String)
    -> EditorMediaWorker.Progress {
    { [weak self] stage, value in
      self?.sendEvent("progress", ["account": account, "project": project, "owner": owner,
        "token": token, "stage": stage, "value": value])
    }
  }
}

private final class EditorColorPickerSession: NSObject, UIColorPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  let controller = EditorColorPickerViewController()
  private let promise: Promise
  private let finished: () -> Void
  private var selected: UIColor
  private var resolved = false

  init(initialHex: String, promise: Promise, finished: @escaping () -> Void) {
    self.promise = promise
    self.finished = finished
    selected = UIColor(editorHex: initialHex) ?? .white
    super.init()
    controller.selectedColor = selected
    controller.supportsAlpha = false
    controller.delegate = self
    controller.onDisappear = { [weak self] in self?.cancel() }
  }

  func colorPickerViewController(_ viewController: UIColorPickerViewController, didSelect color: UIColor, continuously: Bool) {
    selected = color
  }

  func colorPickerViewControllerDidFinish(_ viewController: UIColorPickerViewController) {
    selected = viewController.selectedColor
    resolve()
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { resolve() }

  func cancel() {
    guard !resolved else { return }
    resolved = true
    promise.resolve(nil)
    finished()
  }

  private func resolve() {
    guard !resolved else { return }
    resolved = true
    promise.resolve(selected.editorHex)
    finished()
  }
}

private final class EditorColorPickerViewController: UIColorPickerViewController {
  var onDisappear: (() -> Void)?

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    onDisappear?()
  }
}

private extension UIColor {
  convenience init?(editorHex: String) {
    let value = editorHex.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "")
    guard value.count == 6, let number = UInt64(value, radix: 16) else { return nil }
    self.init(red: CGFloat((number >> 16) & 0xff) / 255, green: CGFloat((number >> 8) & 0xff) / 255,
      blue: CGFloat(number & 0xff) / 255, alpha: 1)
  }

  var editorHex: String {
    let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
    let converted = cgColor.converted(to: srgb, intent: .defaultIntent, options: nil).map(UIColor.init(cgColor:)) ?? self
    var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
    guard converted.getRed(&red, green: &green, blue: &blue, alpha: &alpha) else { return "#FFFFFF" }
    let byte = { (component: CGFloat) in Int((min(1, max(0, component)) * 255).rounded()) }
    return String(format: "#%02X%02X%02X", byte(red), byte(green), byte(blue))
  }
}

/// A drawn picture that an `Image` on the screen can show without a file.
internal final class EditorLookPicture: SharedRef<UIImage> {
  override var nativeRefType: String { "image" }
  override func getAdditionalMemoryPressure() -> Int { ref.cgImage.map { $0.bytesPerRow * $0.height } ?? 0 }
}

public final class VeyrnoxEditorCompositorModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VeyrnoxEditorCompositor")
    // Ready before the Editor opens, and away from the thread that starts the app.
    OnCreate { DispatchQueue.global(qos: .userInitiated).async { _ = EditorFonts.areReady } }
    Function("measureTitle") { (text: String, width: Int, height: Int) -> [String: Double] in
      EditorCompositor.measureTitle(text, width: width, height: height)
    }
    // The player is the one expo-video draws with. An empty look takes the filter off again.
    Function("setLiveLook") { (player: SharedRef<AVPlayer>, lookJSON: String?) in
      let look = lookJSON.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
      let avPlayer = player.ref
      DispatchQueue.main.async { EditorLiveLook.show(look, on: avPlayer) }
    }
    AsyncFunction("lookPictures") { (picture: SharedRef<UIImage>, looksJSON: [String]) -> [EditorLookPicture] in
      let looks = looksJSON.map { (try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any]) ?? [:] }
      guard let image = picture.ref.cgImage else { return [] }
      // A card without its look would show the wrong colours, so it is all of them or none.
      let drawn = EditorLiveLook.stills(image, looks: looks).compactMap { $0 }
      return drawn.count == looks.count ? drawn.map { EditorLookPicture(UIImage(cgImage: $0, scale: 1, orientation: picture.ref.imageOrientation)) } : []
    }
    AsyncFunction("capabilities") { (promise: Promise) in
      promise.resolve(["ok": true, "platform": "ios", "minimumIos": "16.4", "protocolVersion": 2,
        "features": ["timeline-background", "image-source", "graphic-source", "video-source", "fit", "crop", "transform",
          "visual-layering", "blend", "mask", "transition", "clip-animation", "animation-reveal",
          "clip-background-solid", "clip-background-blur", "clip-background-image", "clip-background-gradient", "clip-background-video", "basic-filter", "smart-picture",
          "advanced-colour", "effect", "text-layer", "caption-words", "custom-font", "behind-subject",
          "semantic-mask", "semantic-mask-dynamic", "audio-mix"]])
    }
    AsyncFunction("renderFrame") { (account: String, project: String, owner: String, token: String,
                                     planJSON: String, sources: [String: String],
                                     request: RenderFrameRequest, promise: Promise) in
      EditorCompositor.render(account, project, owner, token, planJSON, sources, request.width, request.height,
        request.index, request.timestampUs, inMemory: request.inMemory, promise: promise)
    }
    Function("discardFrames") { (account: String, project: String, owner: String, token: String, uris: [String]) in
      EditorCompositor.discard(account, project, owner, token, uris)
    }
  }
}

private struct MotionSample {
  var x: Double, y: Double, luminance: Double, correctionX: Double = 0, correctionY: Double = 0, gain: Double = 1
}

private final class EditorMotionJob {
  let identity: EditorMediaIdentity, request: MotionProcessRequest, promise: Promise
  let projectGeneration: Int
  var cancelled = false
  init(_ identity: EditorMediaIdentity, _ request: MotionProcessRequest, _ projectGeneration: Int, _ promise: Promise) {
    self.identity = identity; self.request = request; self.projectGeneration = projectGeneration; self.promise = promise
  }
}

final class EditorMotionWorker {
  static let shared = EditorMotionWorker()
  typealias Progress = (String, Double) -> Void
  private let queue = DispatchQueue(label: "ai.veyrnox.editor-motion")
  private let lock = NSLock()
  private var running: EditorMotionJob?
  private let ci = CIContext(options: [.cacheIntermediates: false])

  func process(_ identity: EditorMediaIdentity, request: MotionProcessRequest, promise: Promise,
               progress: @escaping Progress) {
    guard let generation = EditorMediaWorker.shared.currentProjectGeneration(identity) else {
      promise.resolve(EditorMediaFailure.result(.cancelled).dictionary); return
    }
    let job = EditorMotionJob(identity, request, generation, promise)
    lock.lock(); guard running == nil else { lock.unlock(); promise.resolve(["ok": false, "code": "busy"]); return }
    running = job; lock.unlock()
    queue.async {
      let result = mediaResult { try self.run(job, progress: progress) }
      self.lock.lock(); if job.cancelled { self.deleteOutput(result, identity: identity) }
      self.running = nil; let cancelled = job.cancelled; self.lock.unlock()
      promise.resolve(cancelled ? EditorMediaFailure.result(.cancelled).dictionary : result)
    }
  }
  func cancel(_ identity: EditorMediaIdentity) {
    lock.lock(); if running?.identity == identity { running?.cancelled = true }; lock.unlock()
  }
  func cancelProject(_ account: String, _ project: String) {
    lock.lock(); if running?.identity.account == account && running?.identity.project == project { running?.cancelled = true }; lock.unlock()
  }
  func cancelAll() { lock.lock(); running?.cancelled = true; lock.unlock() }
  private func stopped(_ job: EditorMotionJob) throws {
    lock.lock(); let value = job.cancelled; lock.unlock()
    if value || !EditorMediaWorker.shared.projectIsCurrent(job.identity, generation: job.projectGeneration) {
      throw EditorMediaFailure.result(.cancelled)
    }
  }
  private func deleteOutput(_ value: [String: Any], identity: EditorMediaIdentity) {
    if let id = value["artifactId"] as? String { try? EditorMediaPaths.shared.release(identity.account, project: identity.project, artifactId: id) }
  }

  private func run(_ job: EditorMotionJob, progress: @escaping Progress) throws -> [String: Any] {
    let request = job.request
    let tools = ["stabilize", "flicker", "optical-flow", "track-reframe", "camera-movement"]
    guard tools.contains(request.tool), [24, 25, 30, 50, 60].contains(request.frameRate),
          [360, 480, 720].contains(request.height), (1...30).contains(request.smoothing),
          request.strength.isFinite, (0...1).contains(request.strength),
          request.tool != "optical-flow" || request.height <= 480 else {
      throw EditorMediaFailure.result(.invalidInput, "invalid-motion-options")
    }
    let input = try EditorMediaPaths.shared.inputURL(request.uri, identity: job.identity)
    let sourceBytes = try input.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
    guard sourceBytes > 0, sourceBytes <= 100 * 1024 * 1024 else {
      throw EditorMediaFailure.result(.invalidInput, "motion-source-size")
    }
    let asset = AVURLAsset(url: input)
    guard asset.isReadable, let track = asset.tracks(withMediaType: .video).first else {
      throw EditorMediaFailure.result(.unsupportedCodec, "video-track-missing")
    }
    let sourceSeconds = CMTimeGetSeconds(asset.duration), limit = request.tool == "optical-flow" ? 10.0 : 30.0
    let startSeconds = request.fromSeconds, seconds = request.durationSeconds ?? (sourceSeconds - startSeconds)
    guard sourceSeconds.isFinite, sourceSeconds > 0, startSeconds.isFinite, startSeconds >= 0,
          seconds.isFinite, seconds > 0, seconds <= limit,
          startSeconds + seconds <= sourceSeconds + 1 / Double(request.frameRate) else {
      throw EditorMediaFailure.result(.invalidInput, "motion-duration")
    }
    let natural = track.naturalSize.applying(track.preferredTransform)
    let sourceWidth = abs(natural.width), sourceHeight = abs(natural.height)
    guard sourceWidth >= 8, sourceHeight >= 8, max(sourceWidth, sourceHeight) <= 4096,
          min(sourceWidth, sourceHeight) / max(sourceWidth, sourceHeight) >= 0.1 else {
      throw EditorMediaFailure.result(.invalidInput, "source-too-large")
    }
    let targetAspect = request.tool == "track-reframe" ? request.aspect ?? sourceWidth / sourceHeight : sourceWidth / sourceHeight
    guard [9.0 / 16.0, 1.0, 16.0 / 9.0].contains(where: { request.tool != "track-reframe" || abs($0 - targetAspect) < 0.0001 }) else {
      throw EditorMediaFailure.result(.invalidInput, "invalid-motion-aspect")
    }
    let outputHeight = request.height, outputWidth = max(8, min(1280, Int((Double(outputHeight) * targetAspect / 2).rounded(.down)) * 2))
    let frameCount = Int(ceil(seconds * Double(request.frameRate)))
    guard frameCount > 0, frameCount <= 1800, outputWidth * outputHeight <= 1280 * 720 else {
      throw EditorMediaFailure.result(.invalidInput, "motion-output-too-large")
    }
    let generator = AVAssetImageGenerator(asset: asset); generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 600)
    generator.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 600)
    progress("analysing", 0.02)
    var samples = request.tool == "track-reframe"
      ? try EditorAdvancedMotion.trackReframe(frameCount: frameCount, frameRate: request.frameRate,
          region: EditorAdvancedMotion.Region(x: request.regionX ?? 0.25, y: request.regionY ?? 0.25,
            width: request.regionWidth ?? 0.5, height: request.regionHeight ?? 0.5), smoothing: request.smoothing,
          frame: { index in try generator.copyCGImage(at: CMTime(seconds: startSeconds + Double(index) / Double(request.frameRate),
            preferredTimescale: 600_000), actualTime: nil) },
          cancelled: { job.cancelled || !EditorMediaWorker.shared.projectIsCurrent(job.identity, generation: job.projectGeneration) },
          progress: { progress("analysing", 0.02 + $0 * 0.28) }).map { MotionSample(x: $0.x, y: $0.y, luminance: $0.confidence) }
      : try analyse(generator, startSeconds: startSeconds, count: frameCount, frameRate: request.frameRate, smoothing: request.smoothing,
          job: job) { progress("analysing", 0.02 + $0 * 0.28) }
    try stopped(job)
    if request.tool == "camera-movement" { samples = Array(repeating: MotionSample(x: 0, y: 0, luminance: 0.5), count: frameCount) }

    var pcmId: String?
    if !asset.tracks(withMediaType: .audio).isEmpty {
      var pcm = DecodePcmRequest(); pcm.uri = request.uri; pcm.fromSeconds = startSeconds; pcm.toSeconds = startSeconds + seconds
      pcm.sampleRate = 48_000; pcm.channels = 2
      let decoded = try EditorPcmDecoder.decode(identity: job.identity, projectGeneration: job.projectGeneration, request: pcm,
        paths: EditorMediaPaths.shared,
        cancelled: { job.cancelled || !EditorMediaWorker.shared.projectIsCurrent(job.identity, generation: job.projectGeneration) }) {
          value in progress("preparing", 0.30 + value * 0.08)
        }
      pcmId = decoded["artifactId"] as? String
      guard pcmId != nil else { throw EditorMediaFailure.result(.corruptMedia, "motion-audio-decode") }
    }
    defer { if let pcmId { try? EditorMediaPaths.shared.release(job.identity.account, project: job.identity.project, artifactId: pcmId) } }
    var begin = BeginEncodeRequest(); begin.width = outputWidth; begin.height = outputHeight; begin.fps = request.frameRate
    begin.videoBitRate = outputHeight == 720 ? 6_000_000 : 3_000_000
    begin.alpha = request.alpha == true
    if let pcmId { begin.audioArtifactId = pcmId; begin.audioBitRate = 192_000 }
    let encoder = try EditorMp4Encoder(identity: job.identity, projectGeneration: job.projectGeneration, request: begin, paths: EditorMediaPaths.shared)
    var finished = false
    defer { if !finished { encoder.cancel() } }
    var records: [FrameRecord] = []
    for index in 0..<frameCount {
      try stopped(job)
      let time = min(startSeconds + seconds - 0.000_001, startSeconds + Double(index) / Double(request.frameRate))
      let picture = try generator.copyCGImage(at: CMTime(seconds: time, preferredTimescale: 600_000), actualTime: nil)
      let next: CGImage?
      if request.tool == "optical-flow", index + 1 < frameCount {
        next = try? generator.copyCGImage(at: CMTime(seconds: min(startSeconds + seconds - 0.000_001, startSeconds + Double(index + 1) / Double(request.frameRate)), preferredTimescale: 600_000), actualTime: nil)
      } else { next = nil }
      let bytes = try render(picture, next: next, index: index, count: frameCount, sample: samples[index], request: request,
        outputWidth: outputWidth, outputHeight: outputHeight,
        cancelled: { job.cancelled || !EditorMediaWorker.shared.projectIsCurrent(job.identity, generation: job.projectGeneration) })
      let file = EditorMediaPaths.shared.projectCache(job.identity)
        .appendingPathComponent("vx-frame-\(UUID().uuidString.lowercased()).rgba")
      do { try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true); try bytes.write(to: file, options: .atomic) }
      catch { throw EditorMediaFailure.result(.writeFailed) }
      var record = FrameRecord(); record.uri = file.absoluteString; record.index = index
      record.timestampUs = Int64((Double(index) * 1_000_000 / Double(request.frameRate)).rounded())
      record.byteLength = bytes.count; record.width = outputWidth; record.height = outputHeight; record.stride = outputWidth * 4
      records.append(record)
      if records.count == 8 || index == frameCount - 1 {
        _ = try encoder.append(records, cancelledExternally: {
          job.cancelled || !EditorMediaWorker.shared.projectIsCurrent(job.identity, generation: job.projectGeneration)
        }); records.removeAll(keepingCapacity: true)
      }
      progress("processing", 0.38 + 0.57 * Double(index + 1) / Double(frameCount))
    }
    try stopped(job); progress("finishing", 0.96)
    let result = try encoder.finish(audioArtifactId: pcmId,
      cancelledExternally: { job.cancelled || !EditorMediaWorker.shared.projectIsCurrent(job.identity, generation: job.projectGeneration) },
      validBeforePublish: { !job.cancelled && EditorMediaWorker.shared.projectIsCurrent(job.identity, generation: job.projectGeneration) })
    finished = true; progress("finishing", 1)
    return result
  }

  private func analyse(_ generator: AVAssetImageGenerator, startSeconds: Double, count: Int, frameRate: Int, smoothing: Int,
                       job: EditorMotionJob, progress: (Double) -> Void) throws -> [MotionSample] {
    var samples: [MotionSample] = [], previous: [UInt8]?, pathX = 0.0, pathY = 0.0
    for index in 0..<count {
      try stopped(job)
      let image = try generator.copyCGImage(at: CMTime(seconds: startSeconds + Double(index) / Double(frameRate), preferredTimescale: 600_000), actualTime: nil)
      let small = grayscale(image, width: 64, height: 36), luminance = small.reduce(0.0) { $0 + Double($1) } / Double(small.count) / 255
      if let previous { let motion = translation(previous, small, width: 64, height: 36); pathX += motion.x; pathY += motion.y }
      samples.append(MotionSample(x: pathX, y: pathY, luminance: luminance)); previous = small
      if index % 3 == 0 { progress(Double(index + 1) / Double(count)) }
    }
    for index in samples.indices {
      let low = max(0, index - smoothing), high = min(samples.count - 1, index + smoothing)
      let window = samples[low...high], avgX = window.reduce(0.0) { $0 + $1.x } / Double(window.count)
      let avgY = window.reduce(0.0) { $0 + $1.y } / Double(window.count)
      let avgLog = window.reduce(0.0) { $0 + log(max(0.03, $1.luminance)) } / Double(window.count)
      samples[index].correctionX = avgX - samples[index].x; samples[index].correctionY = avgY - samples[index].y
      samples[index].gain = min(2, max(0.5, exp(avgLog) / max(0.03, samples[index].luminance)))
    }
    return samples
  }

  private func grayscale(_ image: CGImage, width: Int, height: Int) -> [UInt8] {
    var bytes = [UInt8](repeating: 0, count: width * height)
    bytes.withUnsafeMutableBytes { raw in
      let context = CGContext(data: raw.baseAddress, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
      context.interpolationQuality = .low; context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    }
    return bytes
  }
  private func translation(_ a: [UInt8], _ b: [UInt8], width: Int, height: Int) -> (x: Double, y: Double) {
    var best = Int64.max, bx = 0, by = 0
    for dy in -6...6 { for dx in -6...6 {
      var error: Int64 = 0, count = 0
      for y in 6..<(height - 6) where y + dy >= 0 && y + dy < height {
        for x in 6..<(width - 6) where x + dx >= 0 && x + dx < width {
          error += Int64(abs(Int(a[y * width + x]) - Int(b[(y + dy) * width + x + dx]))); count += 1
        }
      }
      if count > 0 && error < best { best = error; bx = dx; by = dy }
    } }
    return (Double(bx), Double(by))
  }

  private func render(_ image: CGImage, next: CGImage?, index: Int, count: Int, sample: MotionSample,
                      request: MotionProcessRequest, outputWidth: Int, outputHeight: Int,
                      cancelled: () -> Bool) throws -> Data {
    var value = normalized(CIImage(cgImage: image)), crop: CGRect
    let source = value.extent, progress = count > 1 ? Double(index) / Double(count - 1) : 0
    if request.tool == "camera-movement" {
      let fromX = request.fromX ?? 0.5, fromY = request.fromY ?? 0.5, fromZoom = request.fromZoom ?? 1
      let toX = request.toX ?? 0.5, toY = request.toY ?? 0.5, toZoom = request.toZoom ?? 1
      guard [fromX, fromY, toX, toY].allSatisfy({ (0...1).contains($0) }), [fromZoom, toZoom].allSatisfy({ (1...3).contains($0) }) else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-camera-movement")
      }
      let eased = progress * progress * (3 - 2 * progress), zoom = fromZoom + (toZoom - fromZoom) * eased
      crop = cropRect(source: source, aspect: Double(outputWidth) / Double(outputHeight), x: fromX + (toX - fromX) * eased,
        y: fromY + (toY - fromY) * eased, zoom: zoom)
    } else if request.tool == "track-reframe" {
      let regionX = request.regionX ?? 0.25, regionY = request.regionY ?? 0.25
      let regionWidth = request.regionWidth ?? 0.5, regionHeight = request.regionHeight ?? 0.5
      guard regionWidth >= 0.05, regionHeight >= 0.05, regionX >= 0, regionY >= 0,
            regionX + regionWidth <= 1, regionY + regionHeight <= 1 else { throw EditorMediaFailure.result(.invalidInput, "invalid-track-region") }
      crop = cropRect(source: source, aspect: Double(outputWidth) / Double(outputHeight),
        x: min(1, max(0, sample.x)), y: min(1, max(0, sample.y)), zoom: 1)
    } else { crop = cropRect(source: source, aspect: Double(outputWidth) / Double(outputHeight), x: 0.5, y: 0.5, zoom: 1) }
    if request.tool == "stabilize" {
      let dx = sample.correctionX / 64 * source.width * request.strength
      let dy = sample.correctionY / 36 * source.height * request.strength
      let zoom = min(1.65, 1 + max(abs(dx) / source.width, abs(dy) / source.height) * 2)
      value = value.transformed(by: CGAffineTransform(translationX: CGFloat(dx), y: CGFloat(dy)))
      crop = cropRect(source: source, aspect: Double(outputWidth) / Double(outputHeight), x: 0.5, y: 0.5, zoom: zoom)
    }
    if request.tool == "flicker" {
      let gain = 1 + (sample.gain - 1) * request.strength
      let filter = CIFilter(name: "CIExposureAdjust")!; filter.setValue(value, forKey: kCIInputImageKey); filter.setValue(log2(gain), forKey: kCIInputEVKey); value = filter.outputImage ?? value
    }
    if request.tool == "optical-flow", let next {
      return try EditorAdvancedMotion.interpolate(image, next, fraction: 0.5, width: outputWidth, height: outputHeight,
        cancelled: cancelled)
    }
    value = value.cropped(to: crop).transformed(by: CGAffineTransform(translationX: -crop.minX, y: -crop.minY))
    let scaleX = CGFloat(outputWidth) / crop.width, scaleY = CGFloat(outputHeight) / crop.height
    value = value.transformed(by: CGAffineTransform(scaleX: scaleX, y: scaleY)).cropped(to: CGRect(x: 0, y: 0, width: outputWidth, height: outputHeight))
    var data = Data(count: outputWidth * outputHeight * 4)
    data.withUnsafeMutableBytes { raw in
      ci.render(value, toBitmap: raw.baseAddress!, rowBytes: outputWidth * 4,
        bounds: CGRect(x: 0, y: 0, width: outputWidth, height: outputHeight), format: .RGBA8,
        colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
    }
    return data
  }
  private func normalized(_ image: CIImage) -> CIImage {
    image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))
  }
  private func cropRect(source: CGRect, aspect: Double, x: Double, y: Double, zoom: Double) -> CGRect {
    var width = source.width, height = source.height
    if Double(width / height) > aspect { width = height * CGFloat(aspect) } else { height = width / CGFloat(aspect) }
    width /= CGFloat(zoom); height /= CGFloat(zoom)
    let originX = min(source.maxX - width, max(source.minX, source.minX + CGFloat(x) * source.width - width / 2))
    let originY = min(source.maxY - height, max(source.minY, source.minY + CGFloat(y) * source.height - height / 2))
    return CGRect(x: originX, y: originY, width: width, height: height)
  }
}

public final class VeyrnoxEditorMotionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VeyrnoxEditorMotion")
    Events("progress")
    AsyncFunction("capabilities") { (promise: Promise) in
      promise.resolve(["ok": true, "platform": "ios", "minimumIos": "16.4",
        "tools": ["stabilize", "flicker", "optical-flow", "track-reframe", "camera-movement"]])
    }
    AsyncFunction("inspect") { (account: String, project: String, owner: String, token: String,
                                 uri: String, promise: Promise) in
      do {
        let identity = try EditorMediaIdentity(account, project, owner, token)
        let url = try EditorMediaPaths.shared.inputURL(uri, identity: identity)
        var result = try EditorFrameSampler.inspect(url: url)
        result["fileSize"] = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        promise.resolve(result)
      } catch let error as EditorMediaFailure { promise.resolve(error.dictionary) }
      catch { promise.resolve(["ok": false, "code": "corrupt-media"]) }
    }
    AsyncFunction("process") { (account: String, project: String, owner: String, token: String,
                                 request: MotionProcessRequest, promise: Promise) in
      do {
        let identity = try EditorMediaIdentity(account, project, owner, token)
        EditorMotionWorker.shared.process(identity, request: request, promise: promise) { [weak self] stage, value in
          self?.sendEvent("progress", ["owner": owner, "token": token, "stage": stage, "value": value])
        }
      } catch { promise.resolve(["ok": false, "code": "invalid-input"]) }
    }
    Function("cancel") { (account: String, project: String, owner: String, token: String) in
      if let identity = try? EditorMediaIdentity(account, project, owner, token) { EditorMotionWorker.shared.cancel(identity) }
    }
  }
}

private final class SpeechRun {
  let token: String, promise: Promise
  var task: SFSpeechRecognitionTask?
  var speech = EditorSpeechStretches()
  let temporary: URL?
  var finished = false
  init(token: String, promise: Promise, temporary: URL? = nil) { self.token = token; self.promise = promise; self.temporary = temporary }
}

private final class EditorSpeechWorker {
  static let shared = EditorSpeechWorker()
  private let lock = NSLock()
  private var runs: [String: SpeechRun] = [:]
  private let authorizationKey = "ai.veyrnox.editor-speech-was-authorized"

  func permission() -> [String: Any] {
    let state = permissionName(SFSpeechRecognizer.authorizationStatus())
    if state == "authorized" { UserDefaults.standard.set(true, forKey: authorizationKey) }
    let revoked = UserDefaults.standard.bool(forKey: authorizationKey) && state == "denied"
    return ["ok": true, "permission": revoked ? "revoked" : state]
  }
  func requestPermission(_ promise: Promise) {
    SFSpeechRecognizer.requestAuthorization { _ in DispatchQueue.main.async { promise.resolve(self.permission()) } }
  }
  func capabilities(locale: String) -> [String: Any] {
    let available: Bool
    if #available(iOS 26.0, *) { available = true } else { available = false }
    guard locale.utf8.count <= 80, let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)) else {
      return ["ok": true, "platform": "ios", "minimumIos": "16.4", "automaticCaptions": false,
        "onDeviceRecognition": false, "translation": available,
        "translationGate": available ? NSNull() : "ios-translation-requires-ios-26"]
    }
    return ["ok": true, "platform": "ios", "minimumIos": "16.4", "automaticCaptions": true,
      "onDeviceRecognition": recognizer.supportsOnDeviceRecognition, "translation": available,
      "translationGate": available ? NSNull() : "ios-translation-requires-ios-26"]
  }
  func translate(_ source: String, _ target: String, _ texts: [String], promise: Promise) {
    guard source.utf8.count <= 80, target.utf8.count <= 80, !source.isEmpty, !target.isEmpty,
          !texts.isEmpty, texts.count <= 150, texts.allSatisfy({ !$0.isEmpty && $0.utf8.count <= 4_000 }),
          texts.reduce(0, { $0 + $1.utf8.count }) <= 40_000 else {
      promise.resolve(["ok": false, "code": "invalid-input"]); return
    }
    guard #available(iOS 26.0, *) else {
      promise.resolve(["ok": false, "code": "translation-unavailable"]); return
    }
    Task { @MainActor in
      do {
        let session = TranslationSession(installedSource: Locale.Language(identifier: source),
          target: Locale.Language(identifier: target))
        var output: [String] = []
        for text in texts { output.append(try await session.translate(text).targetText) }
        promise.resolve(["ok": true, "onDevice": true, "sourceLocale": source,
          "targetLocale": target, "texts": output])
      } catch { promise.resolve(["ok": false, "code": "languages-not-installed"]) }
    }
  }
  func transcribe(_ identity: EditorMediaIdentity, uri: String, locale: String, promise: Promise) {
    guard SFSpeechRecognizer.authorizationStatus() == .authorized,
          locale.utf8.count <= 80, let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)),
          recognizer.supportsOnDeviceRecognition,
          let url = try? EditorMediaPaths.shared.inputURL(uri, identity: identity) else {
      promise.resolve(["ok": false, "code": SFSpeechRecognizer.authorizationStatus() == .authorized
        ? "on-device-unavailable" : "permission-denied"]); return
    }
    let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
    let asset = AVURLAsset(url: url), duration = CMTimeGetSeconds(asset.duration)
    guard values?.isRegularFile == true, let bytes = values?.fileSize, bytes > 0, bytes <= 100 * 1024 * 1024,
          duration.isFinite, duration > 0, duration <= 30 else {
      promise.resolve(["ok": false, "code": "invalid-input"]); return
    }
    start(identity, url: url, locale: locale, promise: promise)
  }
  func transcribePcm(_ identity: EditorMediaIdentity, artifactId: String, locale: String, promise: Promise) {
    guard SFSpeechRecognizer.authorizationStatus() == .authorized,
          let folder = try? EditorMediaPaths.shared.artifactFolder(identity.account, project: identity.project, artifactId: artifactId),
          let raw = try? EditorMediaPaths.shared.artifactFile(folder, name: "audio.f32le"),
          let manifestURL = try? EditorMediaPaths.shared.artifactFile(folder, name: "pcm.json"),
          let manifestData = try? Data(contentsOf: manifestURL),
          let manifest = try? JSONSerialization.jsonObject(with: manifestData) as? [String: Any],
          manifest["sampleRate"] as? Int == 48_000, manifest["channels"] as? Int == 2,
          manifest["format"] as? String == "f32le-interleaved", let bytes = manifest["bytes"] as? Int,
          bytes > 0, bytes <= 30 * 48_000 * 2 * 4, bytes <= EditorMediaPaths.pcmLimit, bytes % 8 == 0,
          (try? raw.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]))?.isRegularFile == true,
          (try? raw.resourceValues(forKeys: [.fileSizeKey]))?.fileSize == bytes else {
      promise.resolve(["ok": false, "code": "invalid-input"]); return
    }
    let wave = EditorMediaPaths.shared.projectCache(identity).appendingPathComponent("vx-speech-\(UUID().uuidString.lowercased()).wav")
    do { try speechWave(raw: raw, bytes: bytes).write(to: wave, options: .atomic) }
    catch { try? FileManager.default.removeItem(at: wave); promise.resolve(["ok": false, "code": "recognition-failed"]); return }
    start(identity, url: wave, locale: locale, promise: promise, temporary: wave)
  }
  private func start(_ identity: EditorMediaIdentity, url: URL, locale: String, promise: Promise, temporary: URL? = nil) {
    guard locale.utf8.count <= 80, let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)),
          recognizer.supportsOnDeviceRecognition else {
      if let temporary { try? FileManager.default.removeItem(at: temporary) }
      promise.resolve(["ok": false, "code": "on-device-unavailable"]); return
    }
    let run = SpeechRun(token: identity.token, promise: promise, temporary: temporary)
    lock.lock()
    guard runs[identity.token] == nil, runs.count < 2 else {
      lock.unlock(); if let temporary { try? FileManager.default.removeItem(at: temporary) }
      promise.resolve(["ok": false, "code": "busy"]); return
    }
    runs[identity.token] = run; lock.unlock()
    let request = SFSpeechURLRecognitionRequest(url: url)
    request.requiresOnDeviceRecognition = true; request.shouldReportPartialResults = false
    request.addsPunctuation = true
    run.task = recognizer.recognitionTask(with: request) { result, error in
      if let result {
        run.speech.add(result.bestTranscription.segments.map { segment in
          .init(text: segment.substring, startMs: Int((segment.timestamp * 1_000).rounded()),
            durationMs: max(1, Int((segment.duration * 1_000).rounded())))
        }, text: result.bestTranscription.formattedString, isFinal: result.isFinal,
          hasMetadata: result.speechRecognitionMetadata != nil)
      }
      if result?.isFinal == true {
        let segments = run.speech.words.prefix(1_000).map { word in
          ["text": word.text, "startMs": word.startMs, "durationMs": word.durationMs] as [String: Any]
        }
        self.finish(run, value: ["ok": true, "locale": locale, "onDevice": true,
          "text": run.speech.text, "segments": segments])
      } else if error != nil { self.finish(run, value: ["ok": false, "code": "recognition-failed"]) }
    }
  }
  func cancel(_ token: String) {
    lock.lock(); let run = runs[token]; lock.unlock(); run?.task?.cancel()
    if let run { finish(run, value: ["ok": false, "code": "cancelled"]) }
  }
  private func finish(_ run: SpeechRun, value: [String: Any]) {
    lock.lock(); guard !run.finished else { lock.unlock(); return }
    run.finished = true; runs.removeValue(forKey: run.token); lock.unlock()
    if let temporary = run.temporary { try? FileManager.default.removeItem(at: temporary) }
    run.promise.resolve(value)
  }
  private func speechWave(raw: URL, bytes: Int) throws -> Data {
    let pcm = try Data(contentsOf: raw, options: .mappedIfSafe)
    guard pcm.count == bytes else { throw EditorMediaFailure.result(.corruptMedia) }
    var output = Data(); func text(_ value: String) { output.append(value.data(using: .ascii)!) }
    func u16(_ value: UInt16) { var little = value.littleEndian; output.append(Data(bytes: &little, count: 2)) }
    func u32(_ value: UInt32) { var little = value.littleEndian; output.append(Data(bytes: &little, count: 4)) }
    text("RIFF"); u32(UInt32(36 + bytes)); text("WAVEfmt "); u32(16); u16(3); u16(2); u32(48_000)
    u32(48_000 * 2 * 4); u16(8); u16(32); text("data"); u32(UInt32(bytes)); output.append(pcm); return output
  }
  private func permissionName(_ state: SFSpeechRecognizerAuthorizationStatus) -> String {
    switch state {
    case .authorized: return "authorized"
    case .denied: return "denied"
    case .restricted: return "restricted"
    case .notDetermined: return "not-determined"
    @unknown default: return "restricted"
    }
  }
}

public final class VeyrnoxEditorSpeechModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VeyrnoxEditorSpeech")
    AsyncFunction("permission") { (promise: Promise) in promise.resolve(EditorSpeechWorker.shared.permission()) }
    AsyncFunction("requestPermission") { (promise: Promise) in EditorSpeechWorker.shared.requestPermission(promise) }
    AsyncFunction("capabilities") { (locale: String, promise: Promise) in
      promise.resolve(EditorSpeechWorker.shared.capabilities(locale: locale))
    }
    AsyncFunction("transcribe") { (account: String, project: String, owner: String, token: String,
                                     uri: String, locale: String, promise: Promise) in
      do {
        let identity = try EditorMediaIdentity(account, project, owner, token)
        EditorSpeechWorker.shared.transcribe(identity, uri: uri, locale: locale, promise: promise)
      } catch { promise.resolve(["ok": false, "code": "invalid-input"]) }
    }
    AsyncFunction("transcribePcm") { (account: String, project: String, owner: String, token: String,
                                        artifactId: String, locale: String, promise: Promise) in
      do {
        let identity = try EditorMediaIdentity(account, project, owner, token)
        EditorSpeechWorker.shared.transcribePcm(identity, artifactId: artifactId, locale: locale, promise: promise)
      } catch { promise.resolve(["ok": false, "code": "invalid-input"]) }
    }
    AsyncFunction("translate") { (sourceLocale: String, targetLocale: String, texts: [String], promise: Promise) in
      EditorSpeechWorker.shared.translate(sourceLocale, targetLocale, texts, promise: promise)
    }
    Function("cancel") { (token: String) in EditorSpeechWorker.shared.cancel(token) }
  }
}
