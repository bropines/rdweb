// Session.requestScreenshot(): the device takes the screenshot and answers
// with a PNG (ScreenshotRequest/ScreenshotResponse), driven against the
// in-memory server/peer.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "../src/proto/session_pb.js";
import { Session } from "../src/session.js";
import { FakeSocket, PASSWORD, PEER_ID, net, resetNet, serverConfig, sha256, SALT, type FakePeer } from "./peer.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

type Answer = (req: { display: number; sid: string }, p: FakePeer) => void;

function device(answer: Answer | null) {
  resetNet({
    peerInfo: {
      username: "alice",
      hostname: "box",
      platform: "Linux",
      version: "1.5.3",
      displays: [
        { x: 0, y: 0, width: 1920, height: 1080, name: "a", online: true },
        { x: 1920, y: 0, width: 1280, height: 1024, name: "b", online: true },
      ],
      currentDisplay: 0,
    },
    onMessage: (m: Message, p) => {
      if (m.union.case === "screenshotRequest") answer?.({ display: m.union.value.display, sid: m.union.value.sid }, p);
    },
  });
}

const session = () => new Session({ peerId: PEER_ID, server: serverConfig(), rememberedHash: sha256(PASSWORD, SALT) });
const requests = () => net.log.flatMap((m) => (m.union.case === "screenshotRequest" ? [m.union.value] : []));

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("requestScreenshot", () => {
  it("resolves with the device's PNG, for the display shown by default", async () => {
    device((req, p) => p.send({ union: { case: "screenshotResponse", value: { sid: req.sid, msg: "", data: PNG } } }));
    const s = session();
    await s.connect();
    const blob = await s.requestScreenshot();
    expect(blob.type).toBe("image/png");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(PNG);
    expect(requests().map((r) => r.display)).toEqual([0]);
    s.close();
  });

  it("asks for another display when told, and matches answers by sid", async () => {
    const pending: { sid: string; p: FakePeer }[] = [];
    device((req, p) => pending.push({ sid: req.sid, p }));
    const s = session();
    await s.connect();
    const first = s.requestScreenshot({ display: 1 });
    const second = s.requestScreenshot({ display: 0 });
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(requests().map((r) => r.display)).toEqual([1, 0]);
    expect(new Set(requests().map((r) => r.sid)).size).toBe(2);
    // answers arrive out of order; an unknown sid is ignored
    const [a, b] = pending;
    b!.p.send({ union: { case: "screenshotResponse", value: { sid: "someone-else", msg: "", data: new Uint8Array([9]) } } });
    b!.p.send({ union: { case: "screenshotResponse", value: { sid: b!.sid, msg: "", data: new Uint8Array([2]) } } });
    a!.p.send({ union: { case: "screenshotResponse", value: { sid: a!.sid, msg: "", data: new Uint8Array([1]) } } });
    expect(new Uint8Array(await (await first).arrayBuffer())).toEqual(new Uint8Array([1]));
    expect(new Uint8Array(await (await second).arrayBuffer())).toEqual(new Uint8Array([2]));
    s.close();
  });

  it("rejects with the device's text: screenshot-failed", async () => {
    device((req, p) => p.send({ union: { case: "screenshotResponse", value: { sid: req.sid, msg: "Failed to take screenshot, please try again later." } } }));
    const s = session();
    await s.connect();
    await expect(s.requestScreenshot()).rejects.toMatchObject({ code: "screenshot-failed", message: "Failed to take screenshot, please try again later." });
    s.close();
  });

  it("an empty answer is a failure too", async () => {
    device((req, p) => p.send({ union: { case: "screenshotResponse", value: { sid: req.sid } } }));
    const s = session();
    await s.connect();
    await expect(s.requestScreenshot()).rejects.toMatchObject({ code: "screenshot-failed" });
    s.close();
  });

  it("a device that ignores the request: screenshot-timeout", async () => {
    device(null);
    const s = session();
    await s.connect();
    await expect(s.requestScreenshot({ timeoutMs: 50 })).rejects.toMatchObject({ code: "screenshot-timeout" });
    s.close();
  });

  it("closing the session rejects what is pending: closed", async () => {
    device(null);
    const s = session();
    await s.connect();
    const shot = s.requestScreenshot();
    s.close();
    await expect(shot).rejects.toMatchObject({ code: "closed" });
  });

  it("before connecting: state", async () => {
    device(null);
    await expect(session().requestScreenshot()).rejects.toMatchObject({ code: "state" });
  });
});
