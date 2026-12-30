import Foundation
import LocalAuthentication

guard CommandLine.arguments.count == 2 else { exit(1) }
let identity = LAContext()
guard identity.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {exit(1)}
identity.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "确认个人工作台操作：" + CommandLine.arguments[1]) { ok, _ in
    exit(ok ? 0 : 1)
}
dispatchMain()
