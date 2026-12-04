// Session.capabilities, virtual displays, the display list changing during
// the session, and images in the clipboard, against the in-memory peer.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { ClipboardFormat, PermissionInfo_Permission as Permission, type Message, type PeerInfoSchema } from "../src/proto/session_pb.js";
import { zstdCompressSync } from "node:zlib";
import { ALL_VIRTUAL_DISPLAYS, Session } from "../src/session.js";
import type { SessionEventMap } from "../src/types.js";
import { FakeSocket, PASSWORD, PEER_ID, net, resetNet, serverConfig, sha256, SALT } from "./peer.js";

type PeerInfoInit = MessageInitShape<typeof PeerInfoSchema>;

const WINDOWS: PeerInfoInit = {
  username: "bob",
  hostname: "win",
  platform: "Windows",
  version: "1.5.3",
  displays: [
    { x: 0, y: 0, width: 1920, height: 1080, name: "\\\\.\\DISPLAY1", online: true },
    { x: 1920, y: 0, width: 1280, height: 1024, name: "\\\\.\\DISPLAY2", online: true },
  ],
  currentDisplay: 1,
  sasEnabled: true,
  features: { privacyMode: true, terminal: true },
  platformAdditions: JSON.stringify({ is_installed: true, idd_impl: "rustdesk_idd", rustdesk_virtual_displays: [2], supported_privacy_mode_impl: [["privacy_mode_impl_mag", "x"]] }),
  resolutions: { resolutions: [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }] },
};

const sent: Message[] = [];
function device(peerInfo: PeerInfoInit) {
  sent.length = 0;
  resetNet({ peerInfo, onMessage: (m) => void sent.push(m) });
}
const session = (settings: ConstructorParameters<typeof Session>[0]["settings"] = {}) =>
  new Session({ peerId: PEER_ID, server: serverConfig(), rememberedHash: sha256(PASSWORD, SALT), settings });
const misc = () => sent.flatMap((m) => (m.union.case === "misc" ? [m.union.value.union] : []));

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("capabilities", () => {
  it("null until connected", () => {
    device(WINDOWS);
    expect(session().capabilities).toBeNull();
  });

  it("a Windows 1.5.3 service: everything, virtual displays from platform_additions", async () => {
    device(WINDOWS);
    const s = session();
    await s.connect();
    expect(s.capabilities).toEqual({
      control: true,
      clipboard: true,
      clipboardImages: true,
      fileTransfer: true,
      terminal: true,
      deviceScreenshot: true,
      audio: true,
      recording: true,
      privacyMode: true,
      blockInput: true,
      ctrlAltDel: true,
      restart: true,
      changeResolution: true,
      windowsSessions: false,
      virtualDisplays: { impl: "rustdesk", plugged: [2] },
    });
    expect(s.peer?.terminalSupported).toBe(true);
    s.close();
  });

  it("an old Linux device: no screenshot, no images, no virtual displays", async () => {
    device({ username: "a", hostname: "l", platform: "Linux", version: "1.2.7", displays: [{ width: 800, height: 600, online: true }] });
    const s = session();
    await s.connect();
    const c = s.capabilities!;
    expect(c.deviceScreenshot).toBe(false);
    expect(c.clipboardImages).toBe(false);
    expect(c.terminal).toBe(false);
    expect(c.virtualDisplays).toBeNull();
    expect(c.blockInput).toBe(false);
    expect(c.ctrlAltDel).toBe(true);
    s.close();
  });

  it("Windows without the service: no Ctrl+Alt+Del; not installed: no virtual displays", async () => {
    device({ ...WINDOWS, sasEnabled: false, platformAdditions: JSON.stringify({ is_installed: false, idd_impl: "amyuni_idd" }) });
    const s = session();
    await s.connect();
    expect(s.capabilities!.ctrlAltDel).toBe(false);
    expect(s.capabilities!.virtualDisplays).toBeNull();
    s.close();
  });

  it("follows the device's permissions", async () => {
    device(WINDOWS);
    const s = session();
    await s.connect();
    const perm = (permission: Permission, enabled: boolean) =>
      net.peer!.send({ union: { case: "misc", value: { union: { case: "permissionInfo", value: { permission, enabled } } } } });
    const seen = new Promise<void>((r) => s.on("permission", ({ name }) => name === "clipboard" && r()));
    perm(Permission.Keyboard, false);
    perm(Permission.File, false);
    perm(Permission.Recording, false);
    perm(Permission.Clipboard, false);
    await seen;
    const c = s.capabilities!;
    expect([c.control, c.ctrlAltDel, c.fileTransfer, c.recording, c.clipboard, c.clipboardImages]).toEqual([false, false, false, false, false, false]);
    s.close();
  });
});

describe("virtual displays", () => {
  it("sends ToggleVirtualDisplay, and plug out all as -1", async () => {
    device(WINDOWS);
    const s = session();
    await s.connect();
    s.setVirtualDisplay(3, true);
    s.setVirtualDisplay(ALL_VIRTUAL_DISPLAYS, false);
    await vi.waitFor(() => expect(misc().filter((u) => u.case === "toggleVirtualDisplay")).toHaveLength(2));
    const toggles = misc().flatMap((u) => (u.case === "toggleVirtualDisplay" ? [{ display: u.value.display, on: u.value.on }] : []));
    expect(toggles).toEqual([
      { display: 3, on: true },
      { display: -1, on: false },
    ]);
    s.close();
  });

  it("a display change keeps what we know about the device and the monitor shown", async () => {
    device(WINDOWS);
    const s = session();
    await s.connect();
    expect(s.display?.index).toBe(1);
    const peers: SessionEventMap["peer"][] = [];
    s.on("peer", (p) => peers.push(p));
    // what the device sends when a monitor is plugged in: displays and virtual displays only
    net.peer!.send({
      union: {
        case: "peerInfo",
        value: {
          displays: [...WINDOWS.displays!, { x: 3200, y: 0, width: 1920, height: 1080, name: "\\\\.\\DISPLAY3", online: true }],
          currentDisplay: 0,
          platformAdditions: JSON.stringify({ idd_impl: "rustdesk_idd", rustdesk_virtual_displays: [2, 3] }),
        },
      },
    });
    await vi.waitFor(() => expect(peers).toHaveLength(1));
    const p = peers[0]!.peer;
    expect(p.displays).toHaveLength(3);
    expect(p.currentDisplay).toBe(1);
    expect([p.hostname, p.version, p.platform, p.sasEnabled, p.terminalSupported]).toEqual(["win", "1.5.3", "Windows", true, true]);
    expect(p.virtualDisplays).toEqual({ impl: "rustdesk", plugged: [2, 3] });
    expect(s.display?.index).toBe(1);
    // all plugged out: the key is gone from the update
    net.peer!.send({ union: { case: "peerInfo", value: { displays: [WINDOWS.displays![0]!], platformAdditions: JSON.stringify({ idd_impl: "rustdesk_idd" }) } } });
    await vi.waitFor(() => expect(peers).toHaveLength(2));
    expect(peers[1]!.peer.virtualDisplays).toEqual({ impl: "rustdesk", plugged: [] });
    expect(peers[1]!.peer.currentDisplay).toBe(0);
    s.close();
  });

  it("amyuni: a count", async () => {
    device({ ...WINDOWS, platformAdditions: JSON.stringify({ is_installed: true, idd_impl: "amyuni_idd", amyuni_virtual_displays: 2 }) });
    const s = session();
    await s.connect();
    expect(s.capabilities!.virtualDisplays).toEqual({ impl: "amyuni", plugged: [1, 2] });
    s.close();
  });
});

describe("clipboard images", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const clipboards = (items: { format: ClipboardFormat; content: Uint8Array; compress?: boolean; width?: number; height?: number }[]) =>
    net.peer!.send({ union: { case: "multiClipboards", value: { clipboards: items } } });

  it("off (the default): only the text, images ignored, nothing sent", async () => {
    device(WINDOWS);
    const s = session();
    await s.connect();
    const got: SessionEventMap["clipboard"][] = [];
    s.on("clipboard", (c) => got.push(c));
    clipboards([{ format: ClipboardFormat.ImagePng, content: PNG }]);
    clipboards([
      { format: ClipboardFormat.Text, content: new TextEncoder().encode("hi") },
      { format: ClipboardFormat.ImagePng, content: PNG },
    ]);
    await vi.waitFor(() => expect(got).toHaveLength(1));
    expect(got[0]).toEqual({ text: "hi" });
    expect(s.sendClipboardImage(PNG)).toBe(false);
    s.close();
  });

  it("on: PNG with the text, RGBA alone (zstd), and a bad RGBA size is dropped", async () => {
    device(WINDOWS);
    const s = session({ clipboardImages: true });
    await s.connect();
    const got: SessionEventMap["clipboard"][] = [];
    s.on("clipboard", (c) => got.push(c));
    clipboards([
      { format: ClipboardFormat.Text, content: new TextEncoder().encode("cells") },
      { format: ClipboardFormat.ImageRgba, content: new Uint8Array(16), width: 2, height: 2 },
      { format: ClipboardFormat.ImagePng, content: PNG },
    ]);
    const rgba = new Uint8Array(2 * 3 * 4).fill(7);
    clipboards([{ format: ClipboardFormat.ImageRgba, content: new Uint8Array(zstdCompressSync(rgba)), compress: true, width: 2, height: 3 }]);
    clipboards([{ format: ClipboardFormat.ImageRgba, content: new Uint8Array(5), width: 2, height: 3 }]);
    clipboards([{ format: ClipboardFormat.Text, content: new TextEncoder().encode("after") }]);
    await vi.waitFor(() => expect(got).toHaveLength(3));
    expect(got[0]).toEqual({ text: "cells", image: { format: "png", data: PNG } });
    expect(got[1]).toEqual({ text: "", image: { format: "rgba", data: rgba, width: 2, height: 3 } });
    expect(got[2]).toEqual({ text: "after" });
    s.close();
  });

  it("on: sendClipboardImage puts a PNG on the device's clipboard", async () => {
    device(WINDOWS);
    const s = session({ clipboardImages: true });
    await s.connect();
    expect(s.sendClipboardImage(PNG)).toBe(true);
    expect(s.sendClipboardImage(new Uint8Array())).toBe(false);
    await vi.waitFor(() => expect(sent.some((m) => m.union.case === "multiClipboards")).toBe(true));
    const m = sent.find((x) => x.union.case === "multiClipboards")!;
    if (m.union.case !== "multiClipboards") throw new Error();
    expect(m.union.value.clipboards.map((c) => [c.format, [...c.content]])).toEqual([[ClipboardFormat.ImagePng, [...PNG]]]);
    s.updateSettings({ disableClipboard: true });
    expect(s.sendClipboardImage(PNG)).toBe(false);
    s.close();
  });

  it("a device before 1.3.0 gets no image", async () => {
    device({ ...WINDOWS, version: "1.2.9" });
    const s = session({ clipboardImages: true });
    await s.connect();
    expect(s.sendClipboardImage(PNG)).toBe(false);
    s.close();
  });
});
