import test from "node:test";
import assert from "node:assert/strict";
import { isWebSocketUpgrade } from "../src/http.js";

function requestWithUpgrade(value) {
  const headers = new Headers();
  if (value !== undefined) headers.set("Upgrade", value);
  return { headers };
}

test("识别小写 websocket 握手", () => {
  assert.equal(isWebSocketUpgrade(requestWithUpgrade("websocket")), true);
});

test("识别代理改写成 WebSocket 的握手", () => {
  // RFC 7230 规定 Upgrade 值大小写不敏感；部分代理会改写成首字母大写
  assert.equal(isWebSocketUpgrade(requestWithUpgrade("WebSocket")), true);
  assert.equal(isWebSocketUpgrade(requestWithUpgrade("WEBSOCKET")), true);
});

test("普通请求不当作 WebSocket 握手", () => {
  assert.equal(isWebSocketUpgrade(requestWithUpgrade(undefined)), false);
  assert.equal(isWebSocketUpgrade(requestWithUpgrade("h2c")), false);
});
