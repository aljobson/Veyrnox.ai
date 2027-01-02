import Foundation
import Vision
import CoreImage
import AppKit
let args = CommandLine.arguments
let inDir = args[1], outDir = args[2]
let ctx = CIContext()
for f in try! FileManager.default.contentsOfDirectory(atPath: inDir).sorted() where f.hasSuffix(".png") {
  let url = URL(fileURLWithPath: inDir + "/" + f)
  guard let ci = CIImage(contentsOf: url) else { print("no", f); continue }
  let h = VNImageRequestHandler(ciImage: ci)
  let r = VNGenerateForegroundInstanceMaskRequest()
  do {
    try h.perform([r])
    guard let o = r.results?.first else { print("none", f); continue }
    let buf = try o.generateMaskedImage(ofInstances: o.allInstances, from: h, croppedToInstancesExtent: false)
    let out = CIImage(cvPixelBuffer: buf)
    try ctx.writePNGRepresentation(of: out, to: URL(fileURLWithPath: outDir + "/" + f), format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
  } catch { print("err", f, error) }
}
