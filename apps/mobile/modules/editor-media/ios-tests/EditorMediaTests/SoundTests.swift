import AVFoundation
import XCTest
@testable import EditorMedia

/// The sound of a clip: a little too short, too late or missing sound is silence, not a stopped export.
final class SoundTests: EditorMediaTestCase {
  private let fps = 30

  /// A steady tone as AAC, the kind of sound a generated or filmed video carries.
  private func tone(_ name: String, seconds: Double, startingAt start: Double = 0, amplitude: Double = 0.25) throws -> URL {
    let url = folder.appendingPathComponent(name)
    let writer = try AVAssetWriter(outputURL: url, fileType: name.hasSuffix(".mov") ? .mov : .m4a)
    let input = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 128_000])
    writer.add(input)
    XCTAssertTrue(writer.startWriting(), "\(String(describing: writer.error))")
    writer.startSession(atSourceTime: .zero)
    let format = try XCTUnwrap(AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, channels: 2, interleaved: true))
    let total = Int((seconds * 48_000).rounded())
    var done = 0
    while done < total {
      let count = min(4_096, total - done)
      let values = (0..<count * 2).map { Float(amplitude * sin(Double(done + $0 / 2) * 2 * .pi * 440 / 48_000)) }
      var block: CMBlockBuffer?, sample: CMSampleBuffer?
      CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: count * 8, blockAllocator: nil,
        customBlockSource: nil, offsetToData: 0, dataLength: count * 8, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
      _ = values.withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: block!, offsetIntoDestination: 0, dataLength: count * 8) }
      CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: block!, formatDescription: format.formatDescription,
        sampleCount: count, presentationTimeStamp: CMTime(value: Int64((start * 48_000).rounded()) + Int64(done), timescale: 48_000),
        packetDescriptions: nil, sampleBufferOut: &sample)
      while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.001) }
      XCTAssertTrue(input.append(try XCTUnwrap(sample)), "\(String(describing: writer.error))")
      done += count
    }
    input.markAsFinished()
    let finished = expectation(description: "file")
    writer.finishWriting { finished.fulfill() }
    wait(for: [finished], timeout: 30)
    XCTAssertEqual(writer.status, .completed)
    if start > 0 { // The file itself must say that its sound starts late, or the test proves nothing.
      let first = try XCTUnwrap(AVURLAsset(url: url).tracks(withMediaType: .audio).first?.segments.first)
      XCTAssertTrue(first.isEmpty)
      XCTAssertEqual(first.timeMapping.target.duration.seconds, start, accuracy: 0.1)
    }
    return url
  }

  /// The left channel of the finished mix.
  private func mix(_ url: URL, from first: Int = 0, frames: Int, _ changes: [String: Any] = [:]) throws -> [Float] {
    let clip: [String: Any] = ["mediaId": "sound", "start": 0, "in": first, "len": frames, "volume": 1].merging(changes) { $1 }
    let result = mediaResult {
      try EditorAdvancedAudioMix.mix(identity, projectGeneration: 1,
        String(data: JSONSerialization.data(withJSONObject: [clip]), encoding: .utf8)!, ["sound": url.absoluteString], frames, fps,
        cancelled: { false })
    }
    XCTAssertEqual(result["ok"] as? Bool, true, "\(result)")
    let data = try Data(contentsOf: try XCTUnwrap(URL(string: try XCTUnwrap(result["uri"] as? String))))
    let values = data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    return stride(from: 0, to: values.count, by: 2).map { values[$0] }
  }
  private func loudness(_ values: [Float], _ from: Double, _ to: Double) -> Float {
    values[Int(from * 48_000)..<min(values.count, Int(to * 48_000))].map(abs).max() ?? 0
  }

  func testSoundThatEndsAroundTheEndOfTheClip() throws {
    for seconds in [5.97, 6.0, 6.02] {
      let url = try tone("tone-\(Int(seconds * 100)).m4a", seconds: seconds)
      for frames in [180, 179, 178] {
        let values = try mix(url, frames: frames)
        XCTAssertEqual(values.count, frames * 1_600, "\(seconds) s, \(frames) frames")
        XCTAssertGreaterThan(loudness(values, 1, 1.1), 0.1, "\(seconds) s, \(frames) frames")
        XCTAssertGreaterThan(loudness(values, 5.7, 5.8), 0.1, "\(seconds) s, \(frames) frames")
      }
    }
  }

  func testSoundThatStartsLate() throws {
    let values = try mix(try tone("late.mov", seconds: 2, startingAt: 2), frames: 120)
    XCTAssertLessThan(loudness(values, 0.2, 1.5), 0.01)
    XCTAssertGreaterThan(loudness(values, 2.5, 3.5), 0.1)
  }

  func testPartWithoutSoundIsSilence() throws {
    let url = try tone("short.m4a", seconds: 1)
    for first in [30, 45, 120] { XCTAssertLessThan(loudness(try mix(url, from: first, frames: 60), 0.2, 2), 0.01, "from \(first)") }
    let late = try tone("late.mov", seconds: 1, startingAt: 4)
    XCTAssertLessThan(loudness(try mix(late, frames: 60), 0, 2), 0.01)
  }

  func testDamagedFileGivesAReason() throws {
    let url = folder.appendingPathComponent("damaged.m4a")
    try Data((try Data(contentsOf: try tone("whole.m4a", seconds: 2))).prefix(3_000)).write(to: url)
    let plan = try JSONSerialization.data(withJSONObject: [["mediaId": "sound", "start": 0, "in": 0, "len": 30]])
    let result = mediaResult {
      try EditorAdvancedAudioMix.mix(identity, projectGeneration: 1, String(data: plan, encoding: .utf8)!,
        ["sound": url.absoluteString], 30, fps, cancelled: { false })
    }
    XCTAssertEqual(result["ok"] as? Bool, false)
    XCTAssertNotNil(result["reason"], "\(result)")
  }

  func testOneChosenPartAsPlainSound() throws {
    let url = try tone("plain.m4a", seconds: 5.97)
    var request = DecodePcmRequest()
    request.uri = url.absoluteString; request.toSeconds = 6
    let result = mediaResult {
      try EditorPcmDecoder.decode(identity: identity, projectGeneration: 1, request: request, paths: .shared,
        cancelled: { false }, progress: { _ in })
    }
    XCTAssertEqual(result["ok"] as? Bool, true, "\(result)")
  }

  func testWebAverageDistinguishesEncodedSilenceFromSynthesizedGap() throws {
    let silentURL = try tone("encoded-silence.m4a", seconds: 2, amplitude: 0)
    var silentRequest = DecodePcmRequest()
    silentRequest.uri = silentURL.absoluteString
    silentRequest.fromSeconds = 0
    silentRequest.toSeconds = 2
    silentRequest.channels = 1
    silentRequest.mixMode = "web-average"
    let silentResult = mediaResult {
      try EditorPcmDecoder.decode(identity: identity, projectGeneration: 1, request: silentRequest, paths: .shared,
        cancelled: { false }, progress: { _ in })
    }
    XCTAssertEqual(silentResult["ok"] as? Bool, true, "\(silentResult)")
    XCTAssertEqual(silentResult["synthesizedSilence"] as? Bool, false)
    let silentRawURL = try XCTUnwrap(URL(string: try XCTUnwrap(silentResult["uri"] as? String)))
    let silentManifestData = try Data(contentsOf: silentRawURL.deletingLastPathComponent().appendingPathComponent("pcm.json"))
    let silentManifest = try XCTUnwrap(JSONSerialization.jsonObject(with: silentManifestData) as? [String: Any])
    XCTAssertEqual(silentManifest["synthesizedSilence"] as? Bool, false)

    let lateURL = try tone("late-gap.mov", seconds: 2, startingAt: 4)
    var gapRequest = DecodePcmRequest()
    gapRequest.uri = lateURL.absoluteString
    gapRequest.fromSeconds = 0
    gapRequest.toSeconds = 2
    gapRequest.channels = 1
    gapRequest.mixMode = "web-average"
    let gapResult = mediaResult {
      try EditorPcmDecoder.decode(identity: identity, projectGeneration: 1, request: gapRequest, paths: .shared,
        cancelled: { false }, progress: { _ in })
    }
    XCTAssertEqual(gapResult["ok"] as? Bool, true, "\(gapResult)")
    XCTAssertEqual(gapResult["synthesizedSilence"] as? Bool, true)
    XCTAssertEqual((gapResult["segments"] as? [[String: Any]])?.count, 1)
    let gapRawURL = try XCTUnwrap(URL(string: try XCTUnwrap(gapResult["uri"] as? String)))
    let gapManifestData = try Data(contentsOf: gapRawURL.deletingLastPathComponent().appendingPathComponent("pcm.json"))
    let gapManifest = try XCTUnwrap(JSONSerialization.jsonObject(with: gapManifestData) as? [String: Any])
    XCTAssertEqual(gapManifest["synthesizedSilence"] as? Bool, true)
    let gapBytes = try Data(contentsOf: gapRawURL)
    let gapSamples = gapBytes.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    XCTAssertEqual(gapSamples.count, 96_000)
    XCTAssertTrue(gapSamples.allSatisfy { $0 == 0 })
  }
}
