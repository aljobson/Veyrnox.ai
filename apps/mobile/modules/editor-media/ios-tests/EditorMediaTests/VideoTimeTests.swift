import AVFoundation
import XCTest
@testable import EditorMedia

/// The sound of a video can start before its picture or go on after it. The export then asks for a time without a picture.
final class VideoTimeTests: EditorMediaTestCase {
  private let rate: Int32 = 24

  /// Red first, blue last. The first picture comes one frame late, as in a video that Smart Cut made.
  private func lateVideo(frames: Int) throws -> String {
    let url = folder.appendingPathComponent("late.mp4"), size = 128
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: size, AVVideoHeightKey: size])
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: size, kCVPixelBufferHeightKey as String: size])
    writer.add(input)
    XCTAssertTrue(writer.startWriting())
    writer.startSession(atSourceTime: .zero)
    for index in 1...frames {
      while !input.isReadyForMoreMediaData { usleep(1_000) }
      XCTAssertTrue(adaptor.append(try plain(index <= frames / 2 ? [0, 0, 255, 255] : [255, 0, 0, 255], size),
        withPresentationTime: CMTime(value: CMTimeValue(index), timescale: rate)))
    }
    input.markAsFinished()
    writer.endSession(atSourceTime: CMTime(value: CMTimeValue(frames + 1), timescale: rate))
    let finished = expectation(description: "video")
    writer.finishWriting { finished.fulfill() }
    wait(for: [finished], timeout: 30)
    XCTAssertEqual(writer.status, .completed)
    return url.absoluteString
  }

  private func plain(_ bgra: [UInt8], _ size: Int) throws -> CVPixelBuffer {
    var made: CVPixelBuffer?
    CVPixelBufferCreate(nil, size, size, kCVPixelFormatType_32BGRA, nil, &made)
    let buffer = try XCTUnwrap(made)
    CVPixelBufferLockBaseAddress(buffer, []); defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    let base = try XCTUnwrap(CVPixelBufferGetBaseAddress(buffer)).assumingMemoryBound(to: UInt8.self)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    for row in 0..<size { for column in 0..<size { for part in 0..<4 { base[row * stride + column * 4 + part] = bgra[part] } } }
    return buffer
  }

  private func colour(at seconds: Double, in video: String) throws -> String {
    try render([visual("picture", ["media": ["kind": "video"], "sourceTimeSeconds": seconds])], sources: ["picture": video]).name(0.5, 0.5)
  }

  func testTimeBeforeTheFirstPictureGivesTheFirstPicture() throws {
    XCTAssertEqual(try colour(at: 0, in: lateVideo(frames: 12)), "red")
  }

  func testTimeAfterTheLastPictureGivesTheLastPicture() throws {
    XCTAssertEqual(try colour(at: 0.6, in: lateVideo(frames: 12)), "blue")
  }

  func testTimeInsideTheVideoGivesItsOwnPicture() throws {
    let video = try lateVideo(frames: 12)
    XCTAssertEqual(try colour(at: 0.2, in: video), "red")
    XCTAssertEqual(try colour(at: 0.4, in: video), "blue")
  }
}
