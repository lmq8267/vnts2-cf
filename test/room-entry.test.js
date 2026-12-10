import test from "node:test";
import assert from "node:assert/strict";
import { Vnts2Room } from "../src/room.js";

test("DO 入口对首字母大写 Upgrade 也进入 WebSocket 分支", async () => {
  const storage = {
    async get() { return undefined; },
    async put() {},
    async delete() {},
    async setAlarm() {}
  };
  const room = new Vnts2Room({ storage, waitUntil() {} }, {});
  room.acceptWebSocket = () => new Response("accepted", { status: 200 });
  const response = await room.fetch(new Request("https://example.com/", {
    headers: { Upgrade: "WebSocket" }
  }));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "accepted");
});

test("房间页只展示认证网络，不混入其他网络的同名网关", () => {
  const storage = {
    async get() { return undefined; },
    async put() {},
    async delete() {},
    async setAlarm() {}
  };
  const room = new Vnts2Room({ storage, waitUntil() {} }, {});
  room.ensureNetwork("1234");
  room.ensureNetwork("other-network");
  const info = room.roomInfo("1234");
  assert.equal(info.gateways.length, 1);
  assert.equal(info.networks.length, 1);
  assert.equal(info.gateways[0].networkCode, "1234");
  assert.equal(info.networks[0].networkCode, "1234");
});
