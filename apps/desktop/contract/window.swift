import CoreGraphics
import Foundation

let pid = Int(CommandLine.arguments[1])!
let visible = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
if let item = visible.first(where: {
    $0["kCGWindowOwnerPID"] as? Int == pid && $0["kCGWindowLayer"] as? Int == 0
}), let number = item["kCGWindowNumber"] as? Int {
    print(number)
}
