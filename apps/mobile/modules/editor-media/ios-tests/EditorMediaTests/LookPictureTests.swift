import CoreGraphics
import XCTest
@testable import EditorMedia

/// The filter cards show the person's own picture, so each has to have the colours the filter gives the clip.
final class LookPictureTests: EditorMediaTestCase {
  private func picture(_ width: Int, _ height: Int) throws -> CGImage {
    let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
    context.setFillColor(CGColor(srgbRed: 0.7, green: 0.3, blue: 0.2, alpha: 1)); context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    return try XCTUnwrap(context.makeImage())
  }

  private func colour(_ image: CGImage?) throws -> [Double] {
    var bytes = [UInt8](repeating: 0, count: 4)
    let context = try XCTUnwrap(CGContext(data: &bytes, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
    context.draw(try XCTUnwrap(image), in: CGRect(x: 0, y: 0, width: 1, height: 1))
    return bytes.map(Double.init)
  }

  func testEachCardHasItsOwnLookInTheOrderAsked() throws {
    let looks: [[String: Any]] = [["filter": filter()], ["filter": filter(["saturate": 0])], ["filter": filter(["brightness": 0.5])]]
    let cards = EditorLiveLook.stills(try picture(200, 100), looks: looks)
    XCTAssertEqual(cards.count, 3)
    let plain = try colour(cards[0]), mono = try colour(cards[1]), dark = try colour(cards[2])
    XCTAssertEqual(plain[0], 179, accuracy: 3); XCTAssertEqual(plain[1], 77, accuracy: 3); XCTAssertEqual(plain[2], 51, accuracy: 3)
    XCTAssertEqual(mono[0], mono[1], accuracy: 3); XCTAssertEqual(mono[1], mono[2], accuracy: 3)
    XCTAssertLessThan(dark[0], plain[0] - 30)
  }

  func testALargePictureIsMadeSmallAndKeepsItsShape() throws {
    let card = try XCTUnwrap(EditorLiveLook.stills(try picture(1920, 1080), looks: [["filter": filter()]]).first ?? nil)
    XCTAssertEqual(card.width, 320); XCTAssertEqual(card.height, 180)
  }

  func testCardsAreQuickerThanEveryPixelOfThePicture() throws {
    let straight = [["x": 0.0, "y": 0.0], ["x": 1.0, "y": 1.0]]
    let looks: [[String: Any]] = (0..<12).map { index in
      let red = [["x": 0.0, "y": Double(index) / 400], ["x": 0.25, "y": 0.27], ["x": 0.75, "y": 0.8], ["x": 1.0, "y": 0.98]]
      let none = ["hue": 0.0, "saturation": 0.0, "luminance": 0.0]
      return ["filter": filter(["contrast": 1.1]), "colour": ["exposure": 0.0, "temperature": 0.0, "tint": 0.0, "shadows": 0.0, "highlights": 0.0, "gamma": 1.0,
        "hsl": Dictionary(uniqueKeysWithValues: ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "magenta"].map { ($0, none) }),
        "curves": ["master": straight, "red": red, "green": straight, "blue": straight]] as [String: Any]]
    }
    let started = Date(), cards = EditorLiveLook.stills(try picture(640, 360), looks: looks), took = Date().timeIntervalSince(started)
    XCTAssertEqual(cards.compactMap { $0 }.count, 12)
    let one = pixelByPixel(640, 360, colour: try XCTUnwrap(looks[1]["colour"] as? [String: Any]))
    XCTAssertLessThan(took, one * 12 / 2)
  }
}
