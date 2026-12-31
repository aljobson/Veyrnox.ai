import AVFoundation
import XCTest
@testable import EditorMedia

/// The first picture of a clip comes from the image generator and the next ones from the reader. A difference
/// in colour between the two would show as a flash at the start of every clip.
final class ColourMatchTests: EditorMediaTestCase {
  private func video(_ name: String, full: Bool, tags: [String: Any]?, y: UInt8, cb: UInt8, cr: UInt8) throws -> String {
    let url = folder.appendingPathComponent(name), size = 128
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    var settings: [String: Any] = [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: size, AVVideoHeightKey: size]
    if let tags { settings[AVVideoColorPropertiesKey] = tags }
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
    writer.add(input)
    XCTAssertTrue(writer.startWriting()); writer.startSession(atSourceTime: .zero)
    for index in 0..<8 {
      var made: CVPixelBuffer?
      CVPixelBufferCreate(nil, size, size, full ? kCVPixelFormatType_420YpCbCr8BiPlanarFullRange : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &made)
      let buffer = try XCTUnwrap(made)
      CVPixelBufferLockBaseAddress(buffer, [])
      memset(CVPixelBufferGetBaseAddressOfPlane(buffer, 0)!, Int32(y), CVPixelBufferGetBytesPerRowOfPlane(buffer, 0) * size)
      let chroma = CVPixelBufferGetBaseAddressOfPlane(buffer, 1)!.assumingMemoryBound(to: UInt8.self)
      for at in 0..<(CVPixelBufferGetBytesPerRowOfPlane(buffer, 1) * size / 2) { chroma[at] = at % 2 == 0 ? cb : cr }
      CVPixelBufferUnlockBaseAddress(buffer, [])
      while !input.isReadyForMoreMediaData { usleep(1_000) }
      XCTAssertTrue(adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(index), timescale: 30)))
    }
    input.markAsFinished()
    let finished = expectation(description: "video")
    writer.finishWriting { finished.fulfill() }
    // The first video of a run waits for the encoder to start, which is slow on a machine that has just been turned on.
    wait(for: [finished], timeout: 180)
    return url.absoluteString
  }

  private func colour(_ source: String, frame: Int) throws -> Pixel {
    let result = try answer([visual("picture", ["media": ["kind": "video"], "fit": "cover", "sourceTimeSeconds": Double(frame) / 30])],
      sources: ["picture": source], index: frame, inMemory: true)
    let uri = try XCTUnwrap(result["uri"] as? String, "\(result)"), data = try XCTUnwrap(EditorFrameStore.shared.data(uri, identity: identity))
    EditorCompositor.discard(identity.account, identity.project, identity.owner, identity.token, [uri])
    return Picture(data: data, width: 120, height: 120).pixel(0.5, 0.5)
  }

  func testTheFirstPictureOfAClipHasTheColourOfTheNext() throws {
    let hd = [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
      AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]
    let sd = [AVVideoColorPrimariesKey: AVVideoColorPrimaries_SMPTE_C, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
      AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_601_4]
    let wide = [AVVideoColorPrimariesKey: AVVideoColorPrimaries_P3_D65, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
      AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]
    for (name, full, tags) in [("hd", false, hd), ("sd", false, sd), ("wide", false, wide), ("none", false, nil), ("full", true, hd), ("full-none", true, nil)]
      as [(String, Bool, [String: Any]?)] {
      for (y, cb, cr) in [(120, 100, 160), (60, 150, 110), (200, 128, 128)] as [(UInt8, UInt8, UInt8)] {
        let source = try video("\(name)-\(y).mp4", full: full, tags: tags, y: y, cb: cb, cr: cr)
        let colours = try (0..<4).map { try colour(source, frame: $0) }
        for next in colours.dropFirst() {
          let apart = max(abs(next.red - colours[0].red), abs(next.green - colours[0].green), abs(next.blue - colours[0].blue))
          XCTAssertLessThanOrEqual(apart, 2, "\(name) \(y): \(colours)")
        }
      }
    }
  }
}
