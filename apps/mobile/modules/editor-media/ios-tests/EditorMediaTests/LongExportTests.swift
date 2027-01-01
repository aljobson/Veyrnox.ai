import AVFoundation
import XCTest
@testable import EditorMedia

/// Exports longer than thirty seconds and larger than 720p: the sound is made in pieces, the pictures of a
/// video are read on from one to the next, and finished pictures wait in memory.
final class LongExportTests: EditorMediaTestCase {
  private let fps = 30

  // MARK: Sound

  /// A rising tone with some noise: no two moments sound the same, so a wrong join cannot hide.
  private func sweep(_ name: String, seconds: Double, amplitude: Double = 0.25) throws -> URL {
    let url = folder.appendingPathComponent(name), count = Int(seconds * 48_000)
    var settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2]
    if name.hasSuffix(".caf") {
      settings = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2,
        AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true]
    }
    let file = try AVAudioFile(forWriting: url, settings: settings)
    let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(count)))
    buffer.frameLength = AVAudioFrameCount(count)
    let channels = try XCTUnwrap(buffer.floatChannelData)
    var seed: UInt32 = 1
    for index in 0..<count {
      let time = Double(index) / 48_000
      seed = seed &* 1_664_525 &+ 1_013_904_223
      let noise = (Double(seed >> 8) / Double(1 << 24) - 0.5) * 0.1
      channels[0][index] = Float(amplitude * (sin(2 * .pi * (200 + 60 * time) * time) + noise))
      channels[1][index] = Float(amplitude * (sin(2 * .pi * (310 + 40 * time) * time) - noise))
    }
    try file.write(from: buffer)
    return url
  }

  private func mix(_ clips: [[String: Any]], _ sources: [String: URL], frames: Int, piece: Int) throws -> [Float] {
    let plan = try XCTUnwrap(String(data: JSONSerialization.data(withJSONObject: clips), encoding: .utf8))
    let result = mediaResult {
      try EditorAdvancedAudioMix.mix(identity, projectGeneration: 1, plan, sources.mapValues(\.absoluteString), frames, fps,
        pieceFrames: piece, cancelled: { false })
    }
    XCTAssertEqual(result["ok"] as? Bool, true, "\(result)")
    let data = try Data(contentsOf: try XCTUnwrap(URL(string: try XCTUnwrap(result["uri"] as? String))))
    XCTAssertEqual(data.count, frames * 1_600 * 8)
    return data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
  }
  private func clip(_ changes: [String: Any] = [:]) -> [String: Any] {
    ["mediaId": "sound", "start": 0, "in": 15, "len": 60, "volume": 1].merging(changes) { $1 }
  }

  private static let echo: [String: Any] = ["width": 1.6, "tremoloRate": 5, "tremoloDepth": 0.5, "echoDelay": 0.21,
    "echoDecay": 0.5, "echoRepeats": 3, "echoMix": 0.4]
  private func processing(_ changes: [String: Any]) -> [String: Any] {
    ["pitch": 0, "voice": "none", "noiseReduction": 0, "noiseStart": 0.1, "noiseLength": 0.3, "gateDb": -96].merging(changes) { $1 }
  }

  private func assertNoSeams(_ url: URL, _ cases: [(String, [String: Any])]) throws {
    for (name, changes) in cases {
      let whole = try mix([clip(changes)], ["sound": url], frames: 60, piece: 1_000_000)
      let joined = try mix([clip(changes)], ["sound": url], frames: 60, piece: 30_011)
      XCTAssertGreaterThan(whole.reduce(0) { max($0, abs($1)) }, 0.05, name)
      let difference = zip(whole, joined).reduce(Float(0)) { max($0, abs($1.0 - $1.1)) }
      XCTAssertLessThan(difference, 0.0005, name)
    }
  }

  func testPiecesOfSoundJoinWithoutASeam() throws {
    try assertNoSeams(sweep("sweep.caf", seconds: 5), [
      ("plain", [:]), ("late", ["start": 11, "len": 40]),
      ("fades and pan", ["fadeIn": 20, "fadeOut": 20, "pan": -0.4,
        "mixAutomation": [["frame": 0, "gain": 0.2], ["frame": 50, "gain": 1.5]]]),
      ("echo", ["audioEffects": Self.echo]),
      ("filters", ["eq": ["low": 6, "mid": -4, "high": 5], "audioProcessing": processing(["voice": "radio"])]),
      ("gate and robot", ["audioProcessing": processing(["voice": "robot", "gateDb": -20])]),
    ])
  }

  func testPiecesOfChangedSpeedJoinWithoutASeam() throws {
    let curve: [[String: Any]] = [["frame": 0, "rate": 0.5], ["frame": 30, "rate": 2], ["frame": 60, "rate": 1]]
    try assertNoSeams(sweep("sweep.caf", seconds: 5), [
      ("fast", ["rate": 1.7]), ("backwards", ["in": 100, "reverse": true]),
      ("same pitch", ["rate": 1.5, "preservePitch": true]),
      ("curve, same pitch", ["speedCurve": curve, "preservePitch": true]),
      ("higher", ["audioProcessing": processing(["pitch": 4])]),
    ])
  }

  func testPiecesOfCleanedAndCompressedSoundJoinWithoutASeam() throws {
    try assertNoSeams(sweep("sweep.caf", seconds: 5), [("clean", ["audioProcessing": processing(["noiseReduction": 0.7])])])
    try assertNoSeams(sweep("sweep.m4a", seconds: 5), [("compressed", [:])])
  }

  func testOneLoudMomentTurnsTheWholeMixDownEvenly() throws {
    let sources = ["sound": try sweep("loud.caf", seconds: 5, amplitude: 0.8)]
    let quiet = try mix([clip()], sources, frames: 60, piece: 20_000)
    let loud = try mix([clip(), clip(["start": 45, "in": 60, "len": 15])], sources, frames: 60, piece: 20_000)
    let peak = loud.reduce(0) { max($0, abs($1)) }
    XCTAssertEqual(peak, 1, accuracy: 0.0001)
    let places = [10_000, 50_001, 100_000].filter { abs(quiet[$0]) > 0.05 }
    XCTAssertFalse(places.isEmpty)
    let ratios = places.map { loud[$0] / quiet[$0] }
    for ratio in ratios { XCTAssertEqual(ratio, ratios[0], accuracy: 0.0001); XCTAssertLessThan(ratio, 0.95) }
  }

  // MARK: Pictures

  private let colours: [(String, [UInt8])] = [("red", [0, 0, 255, 255]), ("green", [0, 255, 0, 255]), ("blue", [255, 0, 0, 255]),
    ("yellow", [0, 255, 255, 255]), ("cyan", [255, 255, 0, 255]), ("magenta", [255, 0, 255, 255])]

  /// Every picture has the next colour of the list above its white lower half.
  private func video(_ name: String, frames: Int, width: Int = 128, height: Int = 128, turned: Bool = false,
                     time: (Int) -> Int = { $0 }) throws -> String {
    let url = folder.appendingPathComponent(name)
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: width, AVVideoHeightKey: height])
    if turned { input.transform = CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: CGFloat(height), ty: 0) }
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
    writer.add(input)
    XCTAssertTrue(writer.startWriting()); writer.startSession(atSourceTime: .zero)
    for index in 0..<frames {
      var made: CVPixelBuffer?
      CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_32BGRA, nil, &made)
      let buffer = try XCTUnwrap(made)
      CVPixelBufferLockBaseAddress(buffer, [])
      let base = try XCTUnwrap(CVPixelBufferGetBaseAddress(buffer)), stride = CVPixelBufferGetBytesPerRow(buffer)
      for row in 0..<height {
        var pixel = row < height / 2 ? colours[index % colours.count].1 : [255, 255, 255, 255]
        memset_pattern4(base + row * stride, &pixel, width * 4)
      }
      CVPixelBufferUnlockBaseAddress(buffer, [])
      while !input.isReadyForMoreMediaData { usleep(1_000) }
      XCTAssertTrue(adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(time(index)), timescale: Int32(fps))))
    }
    input.markAsFinished()
    let finished = expectation(description: "video")
    writer.finishWriting { finished.fulfill() }
    wait(for: [finished], timeout: 30)
    return url.absoluteString
  }

  /// One picture of the export, taken from memory as the encoder takes it.
  private func picture(_ source: String, frame: Int, width: Int = 120, height: Int = 120) throws -> Picture {
    let result = try answer([visual("picture", ["media": ["kind": "video"], "fit": "cover", "sourceTimeSeconds": Double(frame) / Double(fps)])],
      sources: ["picture": source], width: width, height: height, index: frame, inMemory: true)
    let uri = try XCTUnwrap(result["uri"] as? String, "\(result)")
    XCTAssertFalse(FileManager.default.fileExists(atPath: try XCTUnwrap(URL(string: uri)).path), "no file for a picture in memory")
    let data = try XCTUnwrap(EditorFrameStore.shared.data(uri, identity: identity))
    EditorCompositor.discard(identity.account, identity.project, identity.owner, identity.token, [uri])
    XCTAssertNil(EditorFrameStore.shared.data(uri, identity: identity))
    return Picture(data: data, width: width, height: height)
  }

  func testEveryPictureOfAVideoComesInItsOwnPlace() throws {
    let source = try video("order.mp4", frames: 60)
    // On, on after a cut forwards, and back to the start.
    for frame in Array(0..<20) + Array(48..<60) + Array(3..<9) {
      XCTAssertEqual(try picture(source, frame: frame).name(0.5, 0.2), colours[frame % colours.count].0, "frame \(frame)")
    }
  }

  func testTwoVideosAtOnceKeepTheirOwnPlaces() throws {
    let first = try video("first.mp4", frames: 40), second = try video("second.mp4", frames: 40)
    for frame in 0..<12 {
      XCTAssertEqual(try picture(first, frame: frame).name(0.5, 0.2), colours[frame % colours.count].0, "first \(frame)")
      XCTAssertEqual(try picture(second, frame: frame + 20).name(0.5, 0.2), colours[(frame + 20) % colours.count].0, "second \(frame)")
    }
  }

  /// A screen recording writes no new picture while nothing on the screen moves.
  func testAPictureThatStaysForSecondsIsReadOnToTheNextOne() throws {
    let source = try video("still.mp4", frames: 3, time: { $0 * 4 * self.fps })
    let cursor = try XCTUnwrap(EditorVideoCursor(url: try XCTUnwrap(URL(string: source)), at: 0))
    for frame in 0..<(5 * fps) {
      let seconds = Double(frame) / Double(fps)
      XCTAssertTrue(cursor.canServe(seconds), "frame \(frame)")
      XCTAssertNotNil(cursor.image(at: seconds), "frame \(frame)")
    }
    XCTAssertFalse(cursor.canServe(30))
    for frame in [0, 60, 119, 120, 149] {
      XCTAssertEqual(try picture(source, frame: frame).name(0.5, 0.2), colours[frame / 120].0, "frame \(frame)")
    }
  }

  func testATurnedVideoIsUprightWhenItIsReadOn() throws {
    let source = try video("turned.mp4", frames: 12, turned: true)
    for frame in 0..<6 { // A quarter turn clockwise brings the coloured upper half to the right.
      let picture = try picture(source, frame: frame)
      XCTAssertEqual([picture.name(0.2, 0.5), picture.name(0.8, 0.5)], ["white", colours[frame % colours.count].0], "frame \(frame)")
    }
  }

  func testAVideoIn1080p() throws {
    let source = try video("large.mp4", frames: 6, width: 1920, height: 1080)
    for frame in 0..<3 {
      let picture = try picture(source, frame: frame, width: 1920, height: 1080)
      XCTAssertEqual([picture.name(0.5, 0.2), picture.name(0.5, 0.8)], [colours[frame].0, "white"], "frame \(frame)")
    }
  }

  func testAPhoneWithEnoughMemoryMakes4KAndNothingLarger() throws {
    let gigabyte: UInt64 = 1024 * 1024 * 1024
    XCTAssertEqual(EditorExportLimits.largestPicture(memory: 3 * gigabyte).side, 1920)
    XCTAssertEqual(EditorExportLimits.largestPicture(memory: 3 * gigabyte).pixels, 1920 * 1080)
    XCTAssertEqual(EditorExportLimits.largestPicture(memory: 4 * gigabyte - gigabyte / 4).side, 3840, "a 4 GB phone reports a little less")
    for (width, height) in [(3842, 2160), (3840, 2162), (2160, 3842)] {
      XCTAssertEqual(try answer([], sources: [:], width: width, height: height)["ok"] as? Bool, false)
    }
  }

  /// Columns of one pixel, black and white in turn: a picture that was made smaller on the way turns grey.
  /// The third is the shape of a phone's photo, which is larger than the part of it that shows.
  func testA4KPictureKeepsEveryPixel() throws {
    for (width, height, tall) in [(3840, 2160, 2160), (2160, 3840, 3840), (3840, 2160, 2880)] {
      var lines = Data([0, 0, 0, 255, 255, 255, 255, 255])
      while lines.count < width * tall * 4 { lines.append(lines) }
      let source = try still("lines-\(width)-\(tall).png", XCTUnwrap(CGImage(width: width, height: tall, bitsPerComponent: 8, bitsPerPixel: 32,
        bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
        provider: XCTUnwrap(CGDataProvider(data: lines as CFData)), decode: nil, shouldInterpolate: false, intent: .defaultIntent)))
      let result = try render([visual("picture", ["fit": "cover"])], sources: ["picture": source], width: width, height: height)
      let row = (0..<8).map { result.pixel((Double(width / 2 + $0) + 0.5) / Double(width), 0.5).red }
      for (index, level) in row.enumerated() { XCTAssertEqual(level, index % 2 * 255, accuracy: 2, "\(width)x\(tall) in \(width)x\(height), \(row)") }
    }
  }

  func testA4KVideoIsReadAndWrittenIn4K() throws {
    let source = try video("uhd.mp4", frames: 4, width: 3840, height: 2160)
    for frame in 0..<2 {
      let picture = try picture(source, frame: frame, width: 3840, height: 2160)
      XCTAssertEqual([picture.name(0.5, 0.2), picture.name(0.5, 0.8)], [colours[frame].0, "white"], "frame \(frame)")
    }
    for (codec, width, height) in [("h264", 3840, 2160), ("hevc", 2160, 3840)] {
      let finished = try encode(frames: 2, announced: 2, fps: 30, width: width, height: height, codec: codec)
      let file = try XCTUnwrap(URL(string: try XCTUnwrap(finished["uri"] as? String)))
      defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
      let track = try XCTUnwrap(AVURLAsset(url: file).tracks(withMediaType: .video).first)
      XCTAssertEqual(track.naturalSize, CGSize(width: width, height: height), codec)
    }
  }

  func testPicturesInMemoryStayWithinTheirLimitAndTheirProject() throws {
    let other = try EditorMediaIdentity("native-tests", "other", "owner", "token"), size = EditorFrameStore.limit / 4
    defer { for id in [identity!, other] { EditorFrameStore.shared.removeProject(account: id.account, project: id.project) } }
    let names = (0..<6).map { "file:///vx-frame-\($0).rgba" }
    for name in names { EditorFrameStore.shared.put(Data(count: size), name: URL(string: name)!.lastPathComponent, identity: identity) }
    XCTAssertEqual(names.map { EditorFrameStore.shared.data($0, identity: identity) != nil }, [false, false, true, true, true, true])
    XCTAssertNil(EditorFrameStore.shared.data(names[5], identity: other))
  }

  // MARK: The file

  private func encode(frames: Int, announced: Int?, fps: Int, sound: String? = nil, width: Int = 64, height: Int = 64,
                      codec: String? = nil) throws -> [String: Any] {
    var settings = BeginEncodeRequest()
    settings.width = width; settings.height = height; settings.codec = codec; settings.fps = fps; settings.frames = announced; settings.audioArtifactId = sound
    let encoder = try EditorMp4Encoder(identity: identity, projectGeneration: 1, request: settings, paths: .shared)
    var isFinished = false
    defer { if !isFinished { encoder.cancel() } } // Cancel also removes a finished file.
    for index in 0..<frames {
      let name = "vx-frame-\(index).rgba"
      EditorFrameStore.shared.put(Data(repeating: 128, count: width * height * 4), name: name, identity: identity)
      var record = FrameRecord()
      record.uri = folder.appendingPathComponent(name).absoluteString; record.index = index
      record.timestampUs = Int64((Double(index) * 1_000_000 / Double(fps)).rounded()); record.byteLength = width * height * 4
      record.width = width; record.height = height; record.stride = width * 4
      _ = try encoder.append([record], cancelledExternally: { false })
    }
    let result = try encoder.finish(audioArtifactId: nil, cancelledExternally: { false }, validBeforePublish: { true })
    isFinished = true
    return result
  }

  func testAVideoLongerThanThirtySecondsKeepsItsPictureAndSound() throws {
    let source = try sweep("long.caf", seconds: 33)
    let plan = try XCTUnwrap(String(data: JSONSerialization.data(withJSONObject: [["mediaId": "sound", "start": 0, "in": 0, "len": 320]]), encoding: .utf8))
    let sound = try EditorAdvancedAudioMix.mix(identity, projectGeneration: 1, plan, ["sound": source.absoluteString], 320, 10, cancelled: { false })
    let finished = try encode(frames: 320, announced: 320, fps: 10, sound: try XCTUnwrap(sound["artifactId"] as? String))
    let file = try XCTUnwrap(URL(string: try XCTUnwrap(finished["uri"] as? String)))
    defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
    let asset = AVURLAsset(url: file)
    for type in [AVMediaType.video, .audio] {
      XCTAssertEqual(CMTimeGetSeconds(try XCTUnwrap(asset.tracks(withMediaType: type).first).timeRange.duration), 32, accuracy: 0.1, "\(type)")
    }
  }

  func testAnExportCannotGoPastWhatItAskedFor() throws {
    XCTAssertThrowsError(try encode(frames: 13, announced: 12, fps: 10))
    XCTAssertThrowsError(try encode(frames: 31, announced: nil, fps: 1), "an older app stays at thirty seconds")
    XCTAssertThrowsError(try encode(frames: 0, announced: EditorExportLimits.seconds * 10 + 1, fps: 10))
  }
}
