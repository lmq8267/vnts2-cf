import test from "node:test";
import assert from "node:assert/strict";
import { Vnts2Room } from "../src/room.js";
import { ProtoWriter } from "../src/protobuf.js";
import { ipToInt } from "../src/ip.js";

function setupRoom() {
  const storage = {
    async get() { return undefined; },
    async put() {},
    async delete() {},
    async setAlarm() {}
  };
  const room = new Vnts2Room({ storage, waitUntil() {} }, {});
  const net = room.ensureNetwork("register-test");
  return { room, net, cfg: net.config };
}

test("注册时拒绝网关、网络地址和广播地址", () => {
  const { room, net, cfg } = setupRoom();
  assert.throws(() => room.allocateIp(net, cfg, { deviceId: "a", ip: cfg.gateway, ipVariable: false }, 1), /网关IP/);
  assert.throws(() => room.allocateIp(net, cfg, { deviceId: "a", ip: cfg.network, ipVariable: false }, 1), /网络地址或广播地址/);
  assert.throws(() => room.allocateIp(net, cfg, { deviceId: "a", ip: cfg.broadcast, ipVariable: false }, 1), /网络地址或广播地址/);
});

test("ip_variable 客户端请求保留地址时自动分配普通地址", () => {
  const { room, net, cfg } = setupRoom();
  const allocated = room.allocateIp(net, cfg, { deviceId: "a", ip: cfg.network, ipVariable: true }, 1);
  assert.ok(allocated.ip !== cfg.gateway);
  assert.ok(allocated.ip !== cfg.network);
  assert.ok(allocated.ip !== cfg.broadcast);
  assert.ok(allocated.ip > cfg.network && allocated.ip < cfg.broadcast);
});

test("互联先建出的空网络由首个本地客户端重新确定网段", async () => {
  const { room, net } = setupRoom();
  assert.equal(net.config.cidr, "10.46.0.0/24");
  room.persistSoon = async () => {};
  const reg = new ProtoWriter();
  reg.string(1, "register-test");
  reg.string(2, "local-a");
  reg.fixed32(3, ipToInt("10.88.0.2"));
  const request = new ProtoWriter();
  request.message(1, reg.finish());
  const session = { id: 1, registered: false, socket: { readyState: 1, send() {} } };
  await room.handleRegister(session, request.finish());
  assert.equal(net.config.cidr, "10.88.0.0/24");
  assert.equal(net.devices.get("local-a").ip, ipToInt("10.88.0.2"));
});
