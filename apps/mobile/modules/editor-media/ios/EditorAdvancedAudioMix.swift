import AVFoundation
import AudioToolbox
import CoreFoundation
import Foundation

/// Bounded, deterministic 48 kHz stereo renderer for the editor's canonical web audio contract.
/// The Expo module intentionally remains a thin admission/ownership layer; this renderer owns no
/// global state and publishes only a generation-fenced PCM artifact.
enum EditorAdvancedAudioMix {
  static let sampleRate = 48_000
  private static let maximumPlanBytes = 256 * 1024
  private static let maximumClips = 80
  private static let maximumSources = 40
  /// The sound is made and written this many samples at a time, so a long video needs no more memory than a short one.
  static let pieceFrames = 10 * sampleRate
  /// Decoding starts on this grid. It is a whole number of samples at 44.1 and 48 kHz and of steps of the
  /// noise filter, so two pieces that overlap hold exactly the same sound there.
  private static let gridFrames = 7_680
  private static let fftSize = 2_048
  private static let fftHop = 512

  static func mix(_ identity: EditorMediaIdentity, projectGeneration: Int, _ mixJSON: String,
                  _ sources: [String: String], _ frames: Int, _ fps: Int,
                  paths: EditorMediaPaths = .shared, pieceFrames: Int = pieceFrames, cancelled: () -> Bool,
                  progress: (Double) -> Void = { _ in }) throws -> [String: Any] {
    guard mixJSON.utf8.count <= maximumPlanBytes, sources.count <= maximumSources,
          (1...EditorExportLimits.frames).contains(frames), (1...EditorExportLimits.framesPerSecond).contains(fps),
          Double(frames) / Double(fps) <= Double(EditorExportLimits.seconds),
          let data = mixJSON.data(using: .utf8),
          let raw = try JSONSerialization.jsonObject(with: data) as? [[String: Any]],
          raw.count <= maximumClips else {
      throw EditorMediaFailure.result(.invalidInput, "invalid-audio-mix")
    }
    let outputFrames = Int((Double(frames) / Double(fps) * Double(sampleRate)).rounded(.up))
    let outputBytes = outputFrames * 2 * MemoryLayout<Float>.size
    guard outputFrames > 0, outputBytes <= EditorExportLimits.soundBytes else {
      throw EditorMediaFailure.result(.invalidInput, "audio-mix-too-large")
    }
    let clips = try raw.map { try Clip($0, fps: fps, sources: sources) }
    let streams = clips.map { EditorAudioClipStream($0, identity: identity, paths: paths) }
    try checkCancellation(cancelled)
    let expected = outputBytes
    let (artifactId, folder) = try paths.makeArtifact(identity, kind: "pcm",
      expected: expected + 4_096, projectGeneration: projectGeneration)
    var published = false
    defer { if !published { try? FileManager.default.removeItem(at: folder) } }
    let rawURL = folder.appendingPathComponent("audio.f32le")
    let peak = try write(streams, frames: outputFrames, pieceFrames: pieceFrames, to: rawURL, cancelled: cancelled, progress: progress)
    do { try EditorAudioOutputContract.normalize(rawURL, peak: peak, pieceBytes: pieceFrames * 8) { try checkCancellation(cancelled) } }
    catch let failure as EditorMediaFailure { throw failure }
    catch { throw EditorMediaFailure.writing(error) }
    guard (try? FileManager.default.attributesOfItem(atPath: rawURL.path)[.size] as? Int) == expected else {
      throw EditorMediaFailure.result(.writeFailed, "invalid-pcm-size")
    }
    let manifest: [String: Any] = ["version": 1, "format": "f32le-interleaved",
      "sampleRate": sampleRate, "channels": 2, "frames": outputFrames, "bytes": expected]
    do {
      try JSONSerialization.data(withJSONObject: manifest)
        .write(to: folder.appendingPathComponent("pcm.json"), options: .atomic)
    } catch { throw EditorMediaFailure.writing(error) }
    try checkCancellation(cancelled)
    try paths.markComplete(folder, bytes: expected, limit: EditorExportLimits.soundBytes,
      kind: "pcm", projectGeneration: projectGeneration)
    published = true
    progress(1)
    return ["ok": true, "artifactId": artifactId, "uri": rawURL.absoluteString, "kind": "pcm",
      "size": expected, "encoding": "f32le-interleaved", "sampleRate": sampleRate,
      "channels": 2, "frames": outputFrames]
  }

  /// Adds up the clips one piece at a time and gives the loudest value of the whole mix.
  private static func write(_ streams: [EditorAudioClipStream], frames: Int, pieceFrames: Int, to url: URL,
                            cancelled: () -> Bool, progress: (Double) -> Void) throws -> Float {
    guard FileManager.default.createFile(atPath: url.path, contents: nil),
          let file = try? FileHandle(forWritingTo: url) else { throw EditorMediaFailure.result(.writeFailed) }
    defer { try? file.close() }
    var peak: Float = 1
    progress(0.02)
    for start in stride(from: 0, to: frames, by: pieceFrames) { try autoreleasepool {
      let end = min(frames, start + pieceFrames)
      var mixed = [Float](repeating: 0, count: (end - start) * 2)
      for stream in streams where stream.first < end && stream.first + stream.count > start {
        try checkCancellation(cancelled)
        let offset = stream.first + stream.position - start
        let piece = try stream.next(upTo: min(stream.count, end - stream.first), cancelled: cancelled)
        for frame in piece[0].indices {
          mixed[(offset + frame) * 2] += piece[0][frame]
          mixed[(offset + frame) * 2 + 1] += piece[1][frame]
        }
      }
      peak = EditorAudioOutputContract.peak(mixed, atLeast: peak)
      do { try mixed.withUnsafeBytes { try file.write(contentsOf: Data($0)) } }
      catch { throw EditorMediaFailure.writing(error) }
      progress(0.02 + 0.93 * Double(end) / Double(frames))
    } }
    return peak
  }

  struct SpeedPoint { let frame: Double, rate: Double }
  struct GainPoint { let frame: Double, gain: Double }
  struct Processing {
    let pitch: Double, voice: String, noiseReduction: Double, noiseStart: Double
    let noiseLength: Double, gateDb: Double
  }
  struct Effects {
    let width: Double, tremoloRate: Double, tremoloDepth: Double
    let echoDelay: Double, echoDecay: Double, echoRepeats: Int, echoMix: Double
  }
  struct Equalizer { let low: Double, mid: Double, high: Double }
  struct Clip {
    let mediaId: String, sourceURL: URL
    let fps: Double
    let start: Double, sourceIn: Double, length: Double, transitionOut: Double, volume: Double
    let fadeIn: Double, fadeOut: Double, rate: Double, reverse: Bool, preservePitch: Bool
    let speedCurve: [SpeedPoint], processing: Processing, effects: Effects
    let pan: Double, equalizer: Equalizer, automation: [GainPoint]

    init(_ raw: [String: Any], fps: Int, sources: [String: String]) throws {
      guard let mediaId = raw["mediaId"] as? String, !mediaId.isEmpty, mediaId.utf8.count <= 100,
            let source = sources[mediaId], let sourceURL = URL(string: source),
            sourceURL.isFileURL, sourceURL.host == nil, sourceURL.query == nil, sourceURL.fragment == nil else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-audio-clip")
      }
      func seconds(_ frameKey: String, _ secondsKey: String) -> Double? {
        if let value = number(raw[frameKey]) { return value / Double(fps) }
        return number(raw[secondsKey])
      }
      guard let start = seconds("start", "timelineStartSeconds"),
            let sourceIn = seconds("in", "sourceStartSeconds"),
            let length = seconds("len", "durationSeconds"),
            start.isFinite, sourceIn.isFinite, length.isFinite,
            start >= 0, sourceIn >= 0, length > 0, length <= Double(EditorExportLimits.seconds) else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-audio-clip")
      }
      let volume = number(raw["volume"]) ?? 1
      let fadeIn = seconds("fadeIn", "fadeInSeconds") ?? 0
      let fadeOut = seconds("fadeOut", "fadeOutSeconds") ?? 0
      let transitionOut = seconds("transitionOut", "transitionOutSeconds") ?? 0
      let rate = number(raw["rate"]) ?? 1
      let reverse = raw["reverse"] as? Bool ?? false
      let preservePitch = raw["preservePitch"] as? Bool ?? false
      guard volume.isFinite, (0...4).contains(volume), fadeIn.isFinite, fadeIn >= 0,
            fadeOut.isFinite, fadeOut >= 0, transitionOut.isFinite, transitionOut >= 0,
            length + transitionOut <= Double(EditorExportLimits.seconds), rate.isFinite, (0.1...8).contains(rate),
            raw["reverse"] == nil || raw["reverse"] is Bool,
            raw["preservePitch"] == nil || raw["preservePitch"] is Bool else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-audio-clip")
      }
      let speed = try Self.speed(raw["speedCurve"])
      let processing = try Self.processing(raw["audioProcessing"])
      let effects = try Self.effects(raw["audioEffects"])
      let pan = number(raw["pan"]) ?? 0
      let equalizer = try Self.equalizer(raw["eq"])
      let automation = try Self.automation(raw["mixAutomation"])
      guard pan.isFinite, (-1...1).contains(pan) else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-audio-clip")
      }
      self.mediaId = mediaId; self.sourceURL = sourceURL; self.fps = Double(fps)
      self.start = start; self.sourceIn = sourceIn; self.length = length; self.transitionOut = transitionOut; self.volume = volume
      self.fadeIn = fadeIn; self.fadeOut = fadeOut; self.rate = rate; self.reverse = reverse
      self.preservePitch = preservePitch; self.speedCurve = speed; self.processing = processing
      self.effects = effects; self.pan = pan; self.equalizer = equalizer; self.automation = automation
    }

    private static func speed(_ value: Any?) throws -> [SpeedPoint] {
      guard let value else { return [] }
      guard let points = value as? [[String: Any]], points.count >= 2, points.count <= 12 else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-speed-curve")
      }
      var result: [SpeedPoint] = []
      for point in points {
        guard Set(point.keys) == ["frame", "rate"], let frame = number(point["frame"]),
              let rate = number(point["rate"]), frame.isFinite, abs(frame) <= Double(EditorExportLimits.frames),
              rate.isFinite, (0.1...8).contains(rate), result.last.map({ frame > $0.frame }) ?? true else {
          throw EditorMediaFailure.result(.invalidInput, "invalid-speed-curve")
        }
        result.append(SpeedPoint(frame: frame, rate: rate))
      }
      return result
    }

    private static func processing(_ value: Any?) throws -> Processing {
      guard let value else { return Processing(pitch: 0, voice: "none", noiseReduction: 0,
        noiseStart: 0, noiseLength: 0.3, gateDb: -96) }
      guard let raw = value as? [String: Any], Set(raw.keys) ==
        ["pitch", "voice", "noiseReduction", "noiseStart", "noiseLength", "gateDb"],
        let pitch = number(raw["pitch"]), let voice = raw["voice"] as? String,
        let reduction = number(raw["noiseReduction"]), let start = number(raw["noiseStart"]),
        let length = number(raw["noiseLength"]), let gate = number(raw["gateDb"]),
        (-12...12).contains(pitch), ["none", "deep", "bright", "radio", "robot"].contains(voice),
        (0...1).contains(reduction), (0...333_333).contains(start), (0.05...2).contains(length),
        (-96 ... -6).contains(gate) else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-audio-processing")
      }
      return Processing(pitch: pitch, voice: voice, noiseReduction: reduction,
        noiseStart: start, noiseLength: length, gateDb: gate)
    }

    private static func effects(_ value: Any?) throws -> Effects {
      guard let value else { return Effects(width: 1, tremoloRate: 4, tremoloDepth: 0,
        echoDelay: 0.2, echoDecay: 0.45, echoRepeats: 3, echoMix: 0) }
      guard let raw = value as? [String: Any], Set(raw.keys) ==
        ["width", "tremoloRate", "tremoloDepth", "echoDelay", "echoDecay", "echoRepeats", "echoMix"],
        let width = number(raw["width"]), let tremoloRate = number(raw["tremoloRate"]),
        let tremoloDepth = number(raw["tremoloDepth"]), let echoDelay = number(raw["echoDelay"]),
        let echoDecay = number(raw["echoDecay"]), let repeats = integer(raw["echoRepeats"]),
        let echoMix = number(raw["echoMix"]), (0...2).contains(width),
        (0.1...20).contains(tremoloRate), (0...1).contains(tremoloDepth),
        (0.01...1).contains(echoDelay), (0.05...0.9).contains(echoDecay),
        (1...8).contains(repeats), (0...1).contains(echoMix),
        echoDelay * Double(repeats) <= 4 else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-audio-effects")
      }
      return Effects(width: width, tremoloRate: tremoloRate, tremoloDepth: tremoloDepth,
        echoDelay: echoDelay, echoDecay: echoDecay, echoRepeats: repeats, echoMix: echoMix)
    }

    private static func equalizer(_ value: Any?) throws -> Equalizer {
      guard let value else { return Equalizer(low: 0, mid: 0, high: 0) }
      guard let raw = value as? [String: Any], Set(raw.keys) == ["low", "mid", "high"],
            let low = number(raw["low"]), let mid = number(raw["mid"]), let high = number(raw["high"]),
            (-24...24).contains(low), (-24...24).contains(mid), (-24...24).contains(high) else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-audio-eq")
      }
      return Equalizer(low: low, mid: mid, high: high)
    }

    private static func automation(_ value: Any?) throws -> [GainPoint] {
      guard let value else { return [] }
      guard let raw = value as? [[String: Any]], raw.count <= 64 else {
        throw EditorMediaFailure.result(.invalidInput, "invalid-mix-automation")
      }
      var result: [GainPoint] = []
      for point in raw {
        guard Set(point.keys) == ["frame", "gain"], let frame = number(point["frame"]),
              let gain = number(point["gain"]), frame.isFinite, frame >= 0,
              gain.isFinite, (0...4).contains(gain), result.last.map({ frame > $0.frame }) ?? true else {
          throw EditorMediaFailure.result(.invalidInput, "invalid-mix-automation")
        }
        result.append(GainPoint(frame: frame, gain: gain))
      }
      return result
    }
  }

  struct Decoded { let start: Double, left: [Float], right: [Float] }

  /// The sound of one part of a file. Places without sound are silence.
  static func decode(_ clip: Clip, from wanted: Double, to: Double, identity: EditorMediaIdentity, paths: EditorMediaPaths,
                     cancelled: () -> Bool) throws -> Decoded {
    let url = try paths.inputURL(clip.sourceURL.absoluteString, identity: identity)
    let from = Double(Int(max(0, wanted) * Double(sampleRate)) / gridFrames * gridFrames) / Double(sampleRate)
    guard from.isFinite, to.isFinite, to > from, to - from <= 241 else {
      throw EditorMediaFailure.result(.invalidInput, "audio-source-range-too-large")
    }
    let asset = AVURLAsset(url: url)
    // A file that cannot be read is not a file without sound.
    guard !asset.tracks.isEmpty else { throw EditorMediaFailure.result(.corruptMedia, "unreadable-media") }
    guard let track = asset.tracks(withMediaType: .audio).first else {
      return Decoded(start: from, left: [], right: [])
    }
    let reader: AVAssetReader
    do { reader = try AVAssetReader(asset: asset) }
    catch { throw EditorMediaFailure.result(.corruptMedia, "audio-reader-unavailable", (error as NSError).code) }
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
      AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMIsFloatKey: true,
      AVLinearPCMIsBigEndianKey: false, AVLinearPCMBitDepthKey: 32,
      AVLinearPCMIsNonInterleaved: false, AVSampleRateKey: sampleRate,
      AVNumberOfChannelsKey: 2,
    ])
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else { throw EditorMediaFailure.result(.unsupportedCodec, "audio-reader-output-refused") }
    reader.add(output)
    reader.timeRange = CMTimeRange(start: CMTime(seconds: from, preferredTimescale: 600_000),
      duration: CMTime(seconds: to - from, preferredTimescale: 600_000))
    guard reader.startReading() else {
      throw EditorMediaFailure.result(.corruptMedia, "audio-reader-start-failed", (reader.error as NSError?)?.code)
    }
    let decodedFrames = Int(ceil((to - from) * Double(sampleRate)))
    var left = [Float](repeating: 0, count: decodedFrames)
    var right = [Float](repeating: 0, count: decodedFrames)
    while let sample = output.copyNextSampleBuffer() {
      try checkCancellation(cancelled, reader: reader)
      guard let description = CMSampleBufferGetFormatDescription(sample),
            let basic = CMAudioFormatDescriptionGetStreamBasicDescription(description)?.pointee,
            basic.mFormatID == kAudioFormatLinearPCM, basic.mSampleRate == Double(sampleRate),
            basic.mChannelsPerFrame == 2, basic.mBitsPerChannel == 32,
            basic.mBytesPerFrame == 8, basic.mFormatFlags & kAudioFormatFlagIsFloat != 0,
            basic.mFormatFlags & kAudioFormatFlagIsNonInterleaved == 0,
            basic.mFormatFlags & kAudioFormatFlagIsBigEndian == 0,
            let block = CMSampleBufferGetDataBuffer(sample) else {
        reader.cancelReading(); throw EditorMediaFailure.result(.unsupportedCodec, "unexpected-pcm-format")
      }
      let bytes = CMBlockBufferGetDataLength(block)
      guard bytes > 0, bytes % 8 == 0 else {
        reader.cancelReading(); throw EditorMediaFailure.result(.corruptMedia, "invalid-pcm-buffer")
      }
      var values = [Float](repeating: 0, count: bytes / 4)
      let status = values.withUnsafeMutableBytes {
        CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: bytes, destination: $0.baseAddress!)
      }
      guard status == noErr else {
        reader.cancelReading(); throw EditorMediaFailure.result(.corruptMedia, "audio-buffer-copy-failed", Int(status))
      }
      let timestamp = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample))
      guard timestamp.isFinite else {
        reader.cancelReading(); throw EditorMediaFailure.result(.corruptMedia, "invalid-pcm-timestamp")
      }
      let destination = Int(((timestamp - from) * Double(sampleRate)).rounded())
      for frame in 0..<(values.count / 2) {
        let index = destination + frame
        if index >= 0, index < decodedFrames {
          left[index] = values[frame * 2]; right[index] = values[frame * 2 + 1]
        }
      }
    }
    try checkCancellation(cancelled, reader: reader)
    guard reader.status == .completed else {
      throw EditorMediaFailure.result(.corruptMedia, "audio-reader-ended-early", (reader.error as NSError?)?.code)
    }
    return Decoded(start: from, left: left, right: right)
  }

  /// What the noise of a file sounds like, learned from the part that holds only noise.
  static func noiseProfile(_ source: Decoded, settings: Processing) throws -> [Double] {
    let size = fftSize, hop = fftHop, bins = size / 2 + 1
    let window = (0..<size).map { 0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size - 1)) }
    var profile = [Double](repeating: 0, count: bins), learned = 0
    var at = settings.noiseStart
    while at + Double(size) / Double(sampleRate) <= settings.noiseStart + settings.noiseLength {
      for channel in 0..<2 {
        var real = (0..<size).map { Double(sample(source, time: at + Double($0) / Double(sampleRate), channel: channel)) * window[$0] }
        var imaginary = [Double](repeating: 0, count: size); fft(&real, &imaginary)
        for bin in 0..<bins { profile[bin] += (real[bin] * real[bin] + imaginary[bin] * imaginary[bin]) * 0.5 }
      }
      learned += 1; at += Double(hop) / Double(sampleRate)
    }
    guard learned > 0 else { throw EditorMediaFailure.result(.invalidInput, "noise-sample-too-short") }
    for bin in 0..<bins { profile[bin] /= Double(learned) }
    return profile
  }

  static func suppressNoise(_ source: Decoded, profile: [Double], settings: Processing,
                            cancelled: () -> Bool) throws -> Decoded {
    let size = fftSize, hop = fftHop
    let window = (0..<size).map { 0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size - 1)) }
    let count = source.left.count
    var out = [[Float](repeating: 0, count: count), [Float](repeating: 0, count: count)]
    var weights = [Double](repeating: 0, count: count), center = 0, batch = 0
    while center < count + size / 2 {
      if batch % 32 == 0 { try checkCancellation(cancelled) }
      let begin = center - size / 2
      for channel in 0..<2 {
        var real = [Double](repeating: 0, count: size), imaginary = [Double](repeating: 0, count: size)
        for index in 0..<size {
          let sourceIndex = begin + index
          let value = sourceIndex >= 0 && sourceIndex < count
            ? (channel == 0 ? source.left[sourceIndex] : source.right[sourceIndex]) : 0
          real[index] = Double(value) * window[index]
        }
        fft(&real, &imaginary)
        for index in 0..<size {
          let bin = index <= size / 2 ? index : size - index
          let power = real[index] * real[index] + imaginary[index] * imaginary[index]
          let gain = sqrt(max(0.025, 1 - settings.noiseReduction * 2 * profile[bin] / max(1e-16, power)))
          real[index] *= gain; imaginary[index] *= gain
        }
        fft(&real, &imaginary, inverse: true)
        for index in 0..<size {
          let destination = begin + index
          if destination < 0 || destination >= count { continue }
          out[channel][destination] += Float(real[index] * window[index])
          if channel == 0 { weights[destination] += window[index] * window[index] }
        }
      }
      center += hop; batch += 1
    }
    for index in 0..<count where weights[index] != 0 {
      out[0][index] /= Float(weights[index]); out[1][index] /= Float(weights[index])
    }
    return Decoded(start: source.start, left: out[0], right: out[1])
  }

  private static func fft(_ real: inout [Double], _ imaginary: inout [Double], inverse: Bool = false) {
    let count = real.count
    var j = 0
    for index in 1..<count {
      var bit = count >> 1
      while j & bit != 0 { j ^= bit; bit >>= 1 }
      j ^= bit
      if index < j { real.swapAt(index, j); imaginary.swapAt(index, j) }
    }
    var size = 2
    while size <= count {
      let angle = (inverse ? 2.0 : -2.0) * Double.pi / Double(size)
      let cosine = cos(angle), sine = sin(angle)
      for base in stride(from: 0, to: count, by: size) {
        var wr = 1.0, wi = 0.0
        for k in 0..<(size / 2) {
          let a = base + k, b = a + size / 2
          let tr = wr * real[b] - wi * imaginary[b], ti = wr * imaginary[b] + wi * real[b]
          real[b] = real[a] - tr; imaginary[b] = imaginary[a] - ti
          real[a] += tr; imaginary[a] += ti
          let next = wr * cosine - wi * sine; wi = wr * sine + wi * cosine; wr = next
        }
      }
      size *= 2
    }
    if inverse { for index in 0..<count { real[index] /= Double(count); imaginary[index] /= Double(count) } }
  }

  static func sample(_ source: Decoded, time: Double, channel: Int) -> Float {
    let samples = channel == 0 ? source.left : source.right
    let position = (time - source.start) * Double(sampleRate), index = Int(floor(position)), fraction = position - floor(position)
    guard index >= 0, index < samples.count else { return 0 }
    let next = index + 1 < samples.count ? samples[index + 1] : samples[index]
    return samples[index] + (next - samples[index]) * Float(fraction)
  }

  static func sourceTime(_ clip: Clip, offsetFrames: Double) -> Double {
    clip.sourceIn + (clip.reverse ? -1 : 1) * sourceAdvance(clip, frame: offsetFrames) / clip.fps
  }
  static func sourceAdvance(_ clip: Clip, frame: Double) -> Double {
    let points = clip.speedCurve
    guard !points.isEmpty else { return frame * clip.rate }
    func primitive(_ value: Double) -> Double {
      var sum = (min(value, points[0].frame) - points[0].frame) * points[0].rate
      if value <= points[0].frame { return sum }
      for index in 1..<points.count {
        let left = points[index - 1], right = points[index], delta = min(value, right.frame) - left.frame
        sum += left.rate * delta + (right.rate - left.rate) * delta * delta / (2 * (right.frame - left.frame))
        if value <= right.frame { return sum }
      }
      return sum + (value - points.last!.frame) * points.last!.rate
    }
    return primitive(frame) - primitive(0)
  }
  static func speedAt(_ clip: Clip, frame: Double) -> Double {
    let points = clip.speedCurve
    guard !points.isEmpty else { return clip.rate }
    let left = points.last(where: { $0.frame <= frame }) ?? points[0]
    let right = points.first(where: { $0.frame >= frame }) ?? points.last!
    return left.frame == right.frame ? left.rate
      : left.rate + (right.rate - left.rate) * (frame - left.frame) / (right.frame - left.frame)
  }
  static func automationGain(_ points: [GainPoint], frame: Double) -> Double {
    guard !points.isEmpty else { return 1 }
    let left = points.last(where: { $0.frame <= frame }) ?? points[0]
    let right = points.first(where: { $0.frame >= frame }) ?? points.last!
    return left.frame == right.frame ? left.gain
      : left.gain + (right.gain - left.gain) * (frame - left.frame) / (right.frame - left.frame)
  }
  private static func number(_ value: Any?) -> Double? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
    let result = number.doubleValue; return result.isFinite ? result : nil
  }
  private static func integer(_ value: Any?) -> Int? {
    guard let number = number(value), number.rounded() == number,
          number >= Double(Int.min), number <= Double(Int.max) else { return nil }
    return Int(number)
  }
  static func checkCancellation(_ cancelled: () -> Bool, reader: AVAssetReader? = nil) throws {
    if cancelled() { reader?.cancelReading(); throw EditorMediaFailure.result(.cancelled) }
  }
}
