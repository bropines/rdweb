// Records the remote screen in the browser (MediaRecorder over the viewer's
// canvas): nothing goes through the device, the file is saved locally.

/** Recording stops by itself (and is saved) at this size. */
export const MAX_RECORDING_BYTES = 1 << 30;

const TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];

export function isRecordingAvailable(): boolean {
  return typeof MediaRecorder !== "undefined" && typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype;
}

export class ScreenRecorder {
  readonly startedAt = Date.now();
  readonly mimeType: string;
  private readonly rec: MediaRecorder;
  private readonly chunks: Blob[] = [];
  private bytes = 0;
  private readonly done: Promise<Blob>;

  /** onLimit: the size cap was reached and recording stopped (the blob is ready from stop()). */
  constructor(
    private readonly stream: MediaStream,
    onLimit: () => void,
  ) {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    this.rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    this.mimeType = this.rec.mimeType || type || "video/webm";
    this.done = new Promise((resolve) => {
      this.rec.onstop = () => {
        for (const t of this.stream.getTracks()) t.stop();
        resolve(new Blob(this.chunks, { type: this.mimeType }));
      };
    });
    this.rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      this.chunks.push(e.data);
      this.bytes += e.data.size;
      if (this.bytes >= MAX_RECORDING_BYTES && this.rec.state === "recording") {
        this.rec.stop();
        onLimit();
      }
    };
    this.rec.start(1000);
  }

  get extension(): string {
    return this.mimeType.includes("mp4") ? "mp4" : "webm";
  }

  /** Stops (if still recording) and resolves with the whole file. */
  stop(): Promise<Blob> {
    if (this.rec.state !== "inactive") this.rec.stop();
    return this.done;
  }
}
