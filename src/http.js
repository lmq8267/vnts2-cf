// Upgrade 头的值按 RFC 7230 是大小写不敏感的 token。
// 部分客户端、公司代理或酒店网络会把 "websocket" 改写成 "WebSocket"，
// 直接做严格比较会把正常握手拒成普通请求，表现为 /test 能打开、客户端连不上。
export function isWebSocketUpgrade(request) {
  return (request.headers.get("Upgrade") || "").toLowerCase() === "websocket";
}
