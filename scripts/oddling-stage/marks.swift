import Foundation
import Vision
import CoreImage
let dir = CommandLine.arguments[1]
var out: [String: Any] = [:]
func pts(_ r: VNFaceLandmarkRegion2D?, _ s: CGSize) -> [[Double]] { (r?.pointsInImage(imageSize: s) ?? []).map { [Double($0.x/s.width), Double(1 - $0.y/s.height)] } }
for f in try FileManager.default.contentsOfDirectory(atPath: dir).sorted() where f.hasSuffix(".png") {
  guard let ci = CIImage(contentsOf: URL(fileURLWithPath: dir + "/" + f)) else { continue }
  let r = VNDetectFaceLandmarksRequest()
  try? VNImageRequestHandler(ciImage: ci).perform([r])
  guard let o = r.results?.max(by: { $0.boundingBox.width < $1.boundingBox.width }), let l = o.landmarks else { continue }
  let s = ci.extent.size, b = o.boundingBox
  out[String(f.dropLast(4))] = ["box": [b.minX, 1 - b.maxY, b.width, b.height].map { Double($0) }, "conf": o.confidence, "le": pts(l.leftEye, s), "re": pts(l.rightEye, s), "lp": pts(l.leftPupil, s), "rp": pts(l.rightPupil, s), "lb": pts(l.leftEyebrow, s), "rb": pts(l.rightEyebrow, s), "jaw": pts(l.faceContour, s), "lips": pts(l.outerLips, s), "inner": pts(l.innerLips, s), "nose": pts(l.nose, s)]
}
try JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]).write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
