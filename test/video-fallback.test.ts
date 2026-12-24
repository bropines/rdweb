import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VideoPipeline, type Codec } from "../src/video.js";

// A stand-in for WebCodecs: each decoder fails every decode while `failing`
// holds its codec, and otherwise outputs one frame.
const failing = new Set<string>();
const decoders: FakeDecoder[] = [];

class FakeDecoder {
  state = "unconfigured";
  decodeQueueSize = 0;
  codec = "";
  constructor(private readonly init: { output: (f: unknown) => void; error: (e: Error) => void }) {
    decoders.push(this);
  }
  configure(config: { codec: string }): void {
    this.codec = config.codec;
    this.state = "configured";
  }
  decode(): void {
    if (failing.has(this.codec)) {
      this.state = "closed";
      this.init.error(new Error("Decoding error."));
      return;
    }
    this.init.output({ displayWidth: 2560, displayHeight: 1440, close() {} });
  }
  close(): void {
    this.state = "closed";
  }
}

class FakeChunk {
  constructor(readonly init: unknown) {}
}

const H264 = "avc1.640034";

beforeEach(() => {
  decoders.length = 0;
  failing.clear();
  vi.stubGlobal("VideoDecoder", FakeDecoder);
  vi.stubGlobal("EncodedVideoChunk", FakeChunk);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function pipeline() {
  const frames: unknown[] = [];
  const failed: Codec[] = [];
  const keyRequests = { n: 0 };
  const v = new VideoPipeline(
    (f) => frames.push(f),
    () => keyRequests.n++,
    () => {},
    (c) => failed.push(c),
  );
  return { v, frames, failed, keyRequests };
}

const key = new Uint8Array([1]);

describe("video decoder failures", () => {
  it("keeps a codec after a single error (a damaged frame)", () => {
    const { v, frames, failed, keyRequests } = pipeline();
    failing.add(H264);
    v.push("h264", key, true, false);
    expect(keyRequests.n).toBe(1);
    failing.clear();
    v.push("h264", key, true, false);
    expect(frames).toHaveLength(1);
    expect(failed).toEqual([]);
  });

  it("resets the count once a frame decodes", () => {
    const { v, failed } = pipeline();
    failing.add(H264);
    v.push("h264", key, true, false);
    failing.clear();
    v.push("h264", key, true, false);
    failing.add(H264);
    v.push("h264", key, true, false);
    expect(failed).toEqual([]);
  });

  it("gives a codec up after two errors in a row, once, and drops its frames", () => {
    const { v, failed } = pipeline();
    failing.add(H264);
    v.push("h264", key, true, false);
    v.push("h264", key, true, false);
    expect(failed).toEqual(["h264"]);
    v.push("h264", key, true, false);
    v.push("h264", key, true, false);
    expect(failed).toEqual(["h264"]);
    expect(decoders).toHaveLength(2);
  });

  it("decodes the codec the peer switches to", () => {
    const { v, frames, failed } = pipeline();
    failing.add(H264);
    v.push("h264", key, true, false);
    v.push("h264", key, true, false);
    v.push("vp9", key, true, false);
    expect(frames).toHaveLength(1);
    expect(failed).toEqual(["h264"]);
    expect(v.stats().codec).toBe("vp9");
  });
});
