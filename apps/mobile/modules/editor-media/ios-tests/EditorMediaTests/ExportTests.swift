import AVFoundation
import XCTest
@testable import EditorMedia

/// One whole export: draw every frame, make the video file, open it again.
final class ExportTests: EditorMediaTestCase {
  func testOneSecondOfAStillBecomesAnUprightVideo() throws {
    let width = 1280, height = 720
    let sources = ["picture": try still("stripes.png", makeImage(1280, 720, redOverBlue))]
    var settings = BeginEncodeRequest()
    settings.width = width; settings.height = height
    let encoder = try EditorMp4Encoder(identity: identity, projectGeneration: 1, request: settings, paths: .shared)
    let started = Date()
    for index in 0..<30 {
      let time = Int64((Double(index) * 1_000_000 / 30).rounded())
      let drawn = try answer([visual("picture", ["offset": index])], sources: sources, width: width, height: height,
        index: index, timestampUs: time)
      var record = FrameRecord()
      record.uri = try XCTUnwrap(drawn["uri"] as? String, "\(drawn)")
      record.index = index; record.timestampUs = time; record.byteLength = width * height * 4
      record.width = width; record.height = height; record.stride = width * 4
      _ = try encoder.append([record], cancelledExternally: { false })
    }
    let finished = try encoder.finish(audioArtifactId: nil, cancelledExternally: { false }, validBeforePublish: { true })
    print("30 frames of 1280 x 720 in \(String(format: "%.2f", -started.timeIntervalSinceNow)) s")
    let asset = AVURLAsset(url: try XCTUnwrap(URL(string: try XCTUnwrap(finished["uri"] as? String))))
    XCTAssertEqual(CMTimeGetSeconds(asset.duration), 1, accuracy: 0.01)

    let track = try XCTUnwrap(asset.tracks(withMediaType: .video).first), reader = try AVAssetReader(asset: asset)
    XCTAssertEqual(track.naturalSize, CGSize(width: width, height: height))
    let output = AVAssetReaderTrackOutput(track: track,
      outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    reader.add(output); XCTAssertTrue(reader.startReading())
    var count = 0
    while let sample = output.copyNextSampleBuffer() {
      guard let buffer = CMSampleBufferGetImageBuffer(sample) else { continue }
      CVPixelBufferLockBaseAddress(buffer, .readOnly); defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
      let base = try XCTUnwrap(CVPixelBufferGetBaseAddress(buffer)).assumingMemoryBound(to: UInt8.self)
      let stride = CVPixelBufferGetBytesPerRow(buffer)
      let colour = { (row: Int) -> String in
        let pixel = base + row * stride + width / 2 * 4
        return colourName((Int(pixel[2]), Int(pixel[1]), Int(pixel[0]), 255))
      }
      XCTAssertEqual([colour(4), colour(height - 5)], ["red", "blue"], "frame \(count)")
      count += 1
    }
    XCTAssertEqual(count, 30)
  }

  func testMissingFileGivesTheTrueReason() throws {
    let nowhere = folder.appendingPathComponent("gone.png").absoluteString
    XCTAssertEqual(try answer([visual()], sources: ["picture": nowhere])["ok"] as? Bool, false)
    XCTAssertEqual(try answer([visual()], sources: [:])["reason"] as? String, "compositor-source-unavailable")
  }
}
