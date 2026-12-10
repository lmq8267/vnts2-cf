import test from "node:test";
import assert from "node:assert/strict";
import { Vnts2Room } from "../src/room.js";
import { encodeServerMessage, makePacket, MSG, parseServerMessage } from "../src/protocol.js";
import { ProtoWriter } from "../src/protobuf.js";
import { ipToInt } from "../src/ip.js";

function setupRoom() {
  const storage = {
    async get() { return undefined; },
    async put() {},
    async delete() {},
    async list() { return new Map(); },
    async setAlarm() {}
  };
  const room = new Vnts2Room({ storage, waitUntil() {} }, { DISABLE_RELAY: "1" });
  room.peerToken = "test-token";
  const net = room.ensureNetwork("relay-test");
  const src = ipToInt("10.46.0.2");
  const dest = ipToInt("10.46.0.3");
  const received = [];
  const socket = (name) => ({ readyState: 1, send: (data) => received.push({ name, data }) });
  const session = { id: 1, networkCode: "relay-test", deviceId: "a", ip: src, socket: socket("a") };
  const srcDevice = { deviceId: "a", ip: src, online: true, sessionId: 1, socket: socket("a") };
  const destDevice = { deviceId: "b", ip: dest, online: true, sessionId: 2, socket: socket("b") };
  net.devices.set("a", srcDevice);
  net.devices.set("b", destDevice);
  net.ipToDevice.set(src, "a");
  net.ipToDevice.set(dest, "b");
  return { room, session, src, dest, received, destDevice };
}

function packet(type, src, dest, extra = {}) {
  return makePacket(type, extra.payload || new Uint8Array(0), { ttl: 5, src, dest, ...extra });
}

test("DISABLE_RELAY 关闭数据中继，保留小包广播、网关 ICMP 与 P2P 信令", async () => {
  const { room, session, src, dest, received } = setupRoom();
  for (const type of [MSG.TURN, MSG.QUIC, MSG.RELAY_PROBE]) {
    received.length = 0;
    await room.handleData(session, packet(type, src, dest));
    assert.equal(received.length, 0, `类型 ${type} 不应被中转`);
  }

  received.length = 0;
  const icmp = new Uint8Array(28);
  icmp[0] = 0x45;
  icmp[2] = 0;
  icmp[3] = 28;
  icmp[9] = 1;
  icmp[20] = 8;
  await room.handleData(session, makePacket(MSG.TURN, icmp, { gateway: true, ttl: 5, src, dest: room.ensureNetwork("relay-test").config.gateway }));
  assert.equal(received.length, 1, "关闭中继后仍应回复网关自身 ICMP");
  assert.equal(received[0].name, "a");

  received.length = 0;
  await room.handleData(session, packet(MSG.BROADCAST, src, dest, { payload: new Uint8Array(100) }));
  assert.equal(received.length, 1, "小包广播应保留，供 ARP/DHCP/发现使用");
  assert.equal(received[0].name, "b");

  received.length = 0;
  await room.handleData(session, packet(MSG.BROADCAST, src, dest, { payload: new Uint8Array(4096) }));
  assert.equal(received.length, 0, "超过 2048 字节的广播不应当作批量数据中继");

  const selective = (type, inner, ips = []) => {
    const writer = new ProtoWriter();
    for (const ip of ips) writer.fixed32(1, ip);
    writer.bytes(2, inner);
    return packet(type, src, dest, { payload: writer.finish() });
  };
  const inner = makePacket(MSG.TURN, new Uint8Array(50), { ttl: 5, src, dest });

  received.length = 0;
  await room.handleData(session, selective(MSG.EXCLUDE_BROADCAST, inner));
  assert.equal(received.length, 1, "小包选择性广播应保留");
  assert.equal(received[0].name, "b");

  received.length = 0;
  await room.handleData(session, selective(MSG.TARGET_BROADCAST, inner, [dest]));
  assert.equal(received.length, 1, "小包定向广播应保留");
  assert.equal(received[0].name, "b");

  received.length = 0;
  const largeInner = makePacket(MSG.TURN, new Uint8Array(4096), { ttl: 5, src, dest });
  await room.handleData(session, selective(MSG.TARGET_BROADCAST, largeInner, [dest]));
  assert.equal(received.length, 0, "超过 2048 字节的选择性广播应丢弃");

  for (const type of [MSG.PUNCH_START_1, MSG.PUNCH_START_2, MSG.PING, MSG.PONG]) {
    received.length = 0;
    await room.handleData(session, packet(type, src, dest));
    assert.equal(received.length, 1, `P2P 基础信令 ${type} 应继续转发`);
    assert.equal(received[0].name, "b");
  }
});

test("DISABLE_RELAY 拒绝互联服务端注入的数据中继，但允许 P2P 信令", async () => {
  const { room, src, dest, received } = setupRoom();
  const peerRequest = (data) => new Request("https://peer.example/peer/message", {
    method: "POST",
    headers: { "X-Peer-Token": room.peerToken },
    body: encodeServerMessage({ forwardData: { networkCode: "relay-test", data } })
  });

  received.length = 0;
  const turnResponse = await room.handlePeerMessage(peerRequest(packet(MSG.TURN, src, dest)));
  const turnBody = parseServerMessage(new Uint8Array(await turnResponse.arrayBuffer()));
  assert.equal(turnBody.authRes.success, false);
  assert.equal(received.length, 0);

  received.length = 0;
  const punchResponse = await room.handlePeerMessage(peerRequest(packet(MSG.PUNCH_START_1, src, dest)));
  const punchBody = parseServerMessage(new Uint8Array(await punchResponse.arrayBuffer()));
  assert.equal(punchBody.authRes.success, true);
  assert.equal(received.length, 1);
  assert.equal(received[0].name, "b");

  const forwardUrl = new URL(`https://peer.example/peer/forward?network=relay-test&dest=${dest}`);
  const forwardRequest = (data) => new Request(forwardUrl, {
    method: "POST",
    headers: { "X-Peer-Token": room.peerToken },
    body: data
  });
  received.length = 0;
  const blockedForward = await room.handlePeerRequest(forwardRequest(packet(MSG.TURN, src, dest)), forwardUrl);
  assert.equal((await blockedForward.json()).delivered, false);
  assert.equal(received.length, 0);

  received.length = 0;
  const allowedForward = await room.handlePeerRequest(forwardRequest(packet(MSG.PUNCH_START_1, src, dest)), forwardUrl);
  assert.equal((await allowedForward.json()).delivered, true);
  assert.equal(received.length, 1);
});
