import type { Codec } from "./video.js";
import type { PeerOs } from "./keymap.js";

export type ImageQualityPreset = "best" | "balanced" | "low" | "custom";
export type CodecPreference = "auto" | Codec;
export type KeyboardModeName = "map" | "translate" | "legacy";

/** Per-session display/control settings, mirroring the desktop client. */
export interface SessionSettings {
  /** "best" = Good image, "balanced", "low" = Optimize reaction time, or "custom". */
  imageQuality: ImageQualityPreset;
  /** Custom quality in percent of the default bitrate (10–100, up to 2000 on own servers). */
  customQuality: number;
  /** Custom frame rate cap (5–120). Used with imageQuality "custom". */
  customFps: number;
  codec: CodecPreference;
  /** Ask for 4:4:4 chroma when the codec and browser support it. */
  trueColor: boolean;
  /** Render the peer's cursor at its reported position even when we did not move it. */
  showRemoteCursor: boolean;
  followRemoteCursor: boolean;
  followRemoteWindow: boolean;
  disableAudio: boolean;
  disableClipboard: boolean;
  lockAfterSessionEnd: boolean;
  /** View only: no keyboard/mouse, no clipboard. */
  viewOnly: boolean;
  /** In view-only mode, show our pointer to the remote user. */
  showMyCursor: boolean;
  keyboardMode: KeyboardModeName;
  /** Swap Ctrl and Cmd (macOS browser controlling a non-mac peer and vice versa). */
  swapCtrlMeta: boolean;
  /**
   * Images in the clipboard both ways (RustDesk 1.3.0+ devices): the `clipboard`
   * event carries the device's copied image, and `sendClipboardImage()` works.
   * Off by default: text only, as before.
   */
  clipboardImages: boolean;
}

export const DEFAULT_SETTINGS: SessionSettings = {
  imageQuality: "balanced",
  customQuality: 50,
  customFps: 30,
  codec: "auto",
  trueColor: false,
  showRemoteCursor: false,
  followRemoteCursor: false,
  followRemoteWindow: false,
  disableAudio: false,
  disableClipboard: false,
  lockAfterSessionEnd: false,
  viewOnly: false,
  showMyCursor: false,
  keyboardMode: "map",
  swapCtrlMeta: false,
  clipboardImages: false,
};

export interface ServerConfig {
  /** WebSocket URL of hbbs, e.g. wss://example.com/ws/id */
  rendezvousUrl: string;
  /**
   * Maps the relay announced by hbbs (host:port, TCP) to a WebSocket URL.
   * Defaults to the same host as rendezvousUrl (/ws/id -> /ws/relay, see
   * relayUrlNextTo): the announced relay is a TCP address for native
   * clients and rarely serves TLS. `announcedRelayUrl` maps it instead.
   */
  relayUrl?: (relayServer: string) => string;
  /** The server's public key (base64 Ed25519, id_ed25519.pub). Required. */
  key: string;
  /** Client access token, for servers that require login. */
  token?: string;
}

export interface SessionOptions {
  server: ServerConfig;
  peerId: string;
  /** Stored SHA256(password || salt) from an earlier "remember password". Ignored with "requestApproval". */
  rememberedHash?: Uint8Array;
  /**
   * "Request approval" (RustDesk 1.5.3): connect sending no password at all,
   * not "rememberedHash" and not login(), and wait for the remote user to
   * accept. Default: off. See ConnectorConfig.requestApproval.
   */
  requestApproval?: boolean;
  /** Request approval: give up after this many ms without an answer (default 2 minutes, 0 = never). */
  approvalTimeoutMs?: number;
  /** Shown to the remote user in the connection request. */
  myName?: string;
  /** Our id as shown on the remote side; defaults to a web-specific marker. */
  myId?: string;
  settings?: Partial<SessionSettings>;
  /** Version string announced to the peer (affects which features it uses). */
  clientVersion?: string;
}

export type SessionState =
  | "idle"
  | "rendezvous"
  | "relay"
  | "handshake"
  | "login"
  | "connected"
  | "closed";

export interface DisplayRect {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  online: boolean;
  cursorEmbedded: boolean;
  /** Physical resolution before the peer's own scaling, if reported. */
  originalWidth: number;
  originalHeight: number;
  scale: number;
}

export interface ResolutionOption {
  width: number;
  height: number;
}

export interface PeerSummary {
  id: string;
  username: string;
  hostname: string;
  platform: string;
  os: PeerOs;
  version: string;
  displays: DisplayRect[];
  currentDisplay: number;
  /** Resolutions the current display can switch to. */
  resolutions: ResolutionOption[];
  /** Codecs the peer can encode that this browser can decode. */
  codecs: Codec[];
  /** Codecs usable in 4:4:4 on both sides. */
  codecs444: Codec[];
  privacyModeSupported: boolean;
  /** Ctrl+Alt+Del can be injected (Windows service mode). */
  sasEnabled: boolean;
  windowsSessions: { sid: number; name: string }[];
  currentWindowsSession: number;
  /** The device offers its terminal (RustDesk 1.4.1+, desktop OS, terminal allowed there). */
  terminalSupported: boolean;
  /**
   * Virtual displays a Windows device can plug in (RustDesk installed as a
   * service), or null. "rustdesk": up to 4 numbered displays, `plugged` lists
   * the ones on (1-based); "amyuni": a count, `plugged` is [1..count].
   */
  virtualDisplays: VirtualDisplays | null;
}

export interface VirtualDisplays {
  impl: "rustdesk" | "amyuni";
  plugged: number[];
}

/**
 * What this device and its permissions allow right now (`Session.capabilities`).
 * Permissions can change during the session: re-read on the `peer` and
 * `permission` events.
 */
export interface PeerCapabilities {
  /** Keyboard and mouse (the device's keyboard permission). */
  control: boolean;
  /** Text clipboard both ways. */
  clipboard: boolean;
  /** Images in the clipboard (RustDesk 1.3.0+, Android 1.3.3+); also needs the clipboardImages setting. */
  clipboardImages: boolean;
  /** File transfer (a separate connection, FileTransferSession). */
  fileTransfer: boolean;
  /** A terminal connection (TerminalSession). */
  terminal: boolean;
  /** Session.requestScreenshot() (RustDesk 1.4.0+). */
  deviceScreenshot: boolean;
  /** Remote audio. */
  audio: boolean;
  /** The device lets this side record the session. */
  recording: boolean;
  privacyMode: boolean;
  /** Block the remote user's input (Windows). */
  blockInput: boolean;
  /** Ctrl+Alt+Del reaches the device (on Windows only with RustDesk running as a service). */
  ctrlAltDel: boolean;
  restart: boolean;
  /** changeResolution() has resolutions to choose from. */
  changeResolution: boolean;
  /** More than one Windows session to pick from (selectWindowsSession). */
  windowsSessions: boolean;
  /** setVirtualDisplay() (Windows, RustDesk installed as a service), with what is plugged in now. */
  virtualDisplays: VirtualDisplays | null;
}

/** An image the device copied: PNG, or raw RGBA pixels (width × height × 4 bytes). */
export type ClipboardImage =
  | { format: "png"; data: Uint8Array }
  | { format: "rgba"; data: Uint8Array; width: number; height: number };

export type PermissionName =
  | "keyboard"
  | "clipboard"
  | "audio"
  | "file"
  | "restart"
  | "recording"
  | "blockInput"
  | "privacyMode";

export interface SessionStats {
  codec: Codec | null;
  chroma444: boolean;
  width: number;
  height: number;
  fps: number;
  kbps: number;
  decoded: number;
  received: number;
  dropped: number;
  /** Round trip measured by the peer, ms. */
  delayMs: number;
  /** Bitrate the peer is currently aiming for, kbit/s. */
  targetKbps: number;
}

export interface CloseInfo {
  reason: string;
  /** True when the peer or server ended the session (not us). */
  remote: boolean;
  /** Reconnecting makes sense (network trouble, peer restart). */
  retryable: boolean;
}

export interface SessionEventMap {
  state: { state: SessionState };
  /** The peer wants a password. `wrong` is set after a failed attempt. */
  password: { wrong: boolean };
  /** The peer wants a 2FA code. */
  twoFactor: { wrong: boolean };
  /** No password needed/known: waiting for the remote user to click accept. */
  waitingForApproval: Record<string, never>;
  /** Login succeeded; `rememberedHash` can be stored for next time if wanted. */
  connected: { peer: PeerSummary; rememberedHash: Uint8Array | null };
  peer: { peer: PeerSummary };
  /** Current display geometry (also fires after a display switch). */
  display: { display: DisplayRect; resolutions: ResolutionOption[] };
  frame: { frame: VideoFrame };
  cursorShape: { id: string };
  cursorPosition: { x: number; y: number };
  /**
   * The remote clipboard changed. With the clipboardImages setting on, `image`
   * is the device's copied image, and `text` may be "" (an image alone).
   */
  clipboard: { text: string; image?: ClipboardImage };
  permission: { name: PermissionName; enabled: boolean };
  message: { type: string; title: string; text: string; link: string };
  chat: { text: string };
  privacyMode: { on: boolean; message: string };
  blockInput: { on: boolean; message: string };
  stats: SessionStats;
  /**
   * The browser could not decode this codec (two decoder errors in a row);
   * the session no longer offers it and the peer switches to another one.
   */
  codecFailed: { codec: Codec };
  /** Remote audio: "blocked" means the browser waits for a user gesture (Session.resumeAudio). */
  audio: { state: import("./audio.js").AudioState };
  close: CloseInfo;
}
