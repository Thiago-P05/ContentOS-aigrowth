import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import {
  TAB_AUDIO_BITS_PER_SECOND,
  TAB_AUDIO_MIME_TYPE,
  MAX_TAB_AUDIO_BYTES,
  MAX_TAB_AUDIO_DURATION_MS,
  YouTubeTabCapture,
  type YouTubeTabCaptureProps,
} from "./youtube-tab-capture";

const harness = vi.hoisted(() => {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const cleanups: Array<() => void> = [];
  let stateIndex = 0;
  let refIndex = 0;
  let effectIndex = 0;
  let effectsInitialized = false;

  return {
    states,
    refs,
    reset() {
      for (const cleanup of cleanups.splice(0)) cleanup();
      states.length = 0;
      refs.length = 0;
      stateIndex = 0;
      refIndex = 0;
      effectIndex = 0;
      effectsInitialized = false;
    },
    beginRender() {
      stateIndex = 0;
      refIndex = 0;
      effectIndex = 0;
    },
    nextState(initial: unknown) {
      const index = stateIndex++;
      if (!(index in states)) {
        states[index] =
          typeof initial === "function"
            ? (initial as () => unknown)()
            : initial;
      }
      return [
        states[index],
        (value: unknown) => {
          states[index] =
            typeof value === "function"
              ? (value as (previous: unknown) => unknown)(states[index])
              : value;
        },
      ];
    },
    nextRef(initial: unknown) {
      const index = refIndex++;
      if (!(index in refs)) refs[index] = { current: initial };
      return refs[index];
    },
    nextEffect(effect: () => void | (() => void)) {
      const index = effectIndex++;
      if (!effectsInitialized && index === 0) {
        effectsInitialized = true;
        const cleanup = effect();
        if (typeof cleanup === "function") cleanups.push(cleanup);
      }
    },
    runCleanups() {
      for (const cleanup of cleanups.splice(0)) cleanup();
    },
  };
});

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useState: harness.nextState as unknown as typeof actual.useState,
    useRef: harness.nextRef as unknown as typeof actual.useRef,
    useEffect: harness.nextEffect as unknown as typeof actual.useEffect,
    useSyncExternalStore: (() =>
      "supported") as unknown as typeof actual.useSyncExternalStore,
  };
});

type FlowTrack = {
  kind: "audio" | "video";
  stop: ReturnType<typeof vi.fn>;
  getSettings: () => { displaySurface?: string };
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  listeners: Map<string, () => void>;
};

function flowTrack(kind: "audio" | "video", displaySurface?: string): FlowTrack {
  const listeners = new Map<string, () => void>();
  return {
    kind,
    stop: vi.fn(),
    getSettings: () => ({ displaySurface }),
    listeners,
    addEventListener: vi.fn((type: string, handler: () => void) => {
      listeners.set(type, handler);
    }),
    removeEventListener: vi.fn((type: string) => {
      listeners.delete(type);
    }),
  };
}

class FlowMediaStream {
  readonly tracks: FlowTrack[];

  constructor(tracks: FlowTrack[]) {
    this.tracks = tracks;
  }

  getTracks() {
    return this.tracks;
  }

  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === "audio");
  }

  getVideoTracks() {
    return this.tracks.filter((track) => track.kind === "video");
  }
}

class FlowMediaRecorder {
  static instances: FlowMediaRecorder[] = [];
  static isTypeSupported = (mimeType: string) =>
    mimeType === TAB_AUDIO_MIME_TYPE;

  state: RecordingState = "inactive";
  mimeType: string;
  readonly stream: MediaStream;
  readonly options: MediaRecorderOptions | undefined;
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(stream: MediaStream, options?: MediaRecorderOptions) {
    this.stream = stream;
    this.options = options;
    this.mimeType = options?.mimeType ?? "";
    FlowMediaRecorder.instances.push(this);
  }

  start = vi.fn(() => {
    this.state = "recording";
  });

  stop = vi.fn(() => {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({
      data: new Blob([new Uint8Array(12_000)], { type: TAB_AUDIO_MIME_TYPE }),
    } as BlobEvent);
    this.onstop?.();
  });
}

type TestProps = {
  children?: ReactNode;
  onClick?: (...args: never[]) => unknown;
  [key: string]: unknown;
};

function findAll(
  node: ReactNode,
  predicate: (node: ReactElement<TestProps>) => boolean,
): ReactElement<TestProps>[] {
  if (Array.isArray(node)) {
    return node.flatMap((child) => findAll(child, predicate));
  }
  if (!isValidElement<TestProps>(node)) return [];
  return [
    ...(predicate(node) ? [node] : []),
    ...findAll(node.props.children, predicate),
  ];
}

function flattenText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join("");
  if (isValidElement<TestProps>(node)) return flattenText(node.props.children);
  return "";
}

function findButton(tree: ReactNode, label: string) {
  return findAll(
    tree,
    (node) => node.type === Button && flattenText(node.props.children).includes(label),
  )[0];
}

function renderTree(onSubmit: YouTubeTabCaptureProps["onSubmit"]) {
  harness.beginRender();
  return YouTubeTabCapture({
    videoId: "dQw4w9WgXcQ",
    disabled: false,
    onSubmit,
  });
}

function setupBrowser(displaySurface: string | undefined = "browser") {
  const video = flowTrack("video", displaySurface);
  const audio = flowTrack("audio");
  const stream = new FlowMediaStream([video, audio]);
  const getDisplayMedia = vi.fn().mockResolvedValue(stream);
  const createObjectURL = vi.fn(() => "blob:youtube-audio");
  const revokeObjectURL = vi.fn();

  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
  vi.stubGlobal("MediaStream", FlowMediaStream);
  vi.stubGlobal("MediaRecorder", FlowMediaRecorder);
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
  FlowMediaRecorder.instances = [];

  return { video, audio, stream, getDisplayMedia, createObjectURL, revokeObjectURL };
}

beforeEach(() => {
  harness.reset();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
});

afterEach(() => {
  harness.runCleanups();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("youtube tab capture: interacción", () => {
  it("pide la pestaña solo al hacer clic, graba, preescucha y respeta onSubmit", async () => {
    const { video, audio, getDisplayMedia, createObjectURL, revokeObjectURL } =
      setupBrowser();
    const onSubmit = vi.fn(async (audio: Blob) => {
      void audio;
      return true;
    });
    let tree = renderTree(onSubmit);

    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    await findButton(
      tree,
      "Compartir pestaña y grabar audio",
    ).props.onClick?.();

    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(audio.stop).not.toHaveBeenCalled();
    expect(FlowMediaRecorder.instances[0]?.options).toEqual({
      mimeType: TAB_AUDIO_MIME_TYPE,
      audioBitsPerSecond: TAB_AUDIO_BITS_PER_SECOND,
    });
    expect(
      FlowMediaRecorder.instances[0]?.stream.getVideoTracks(),
    ).toHaveLength(0);

    tree = renderTree(onSubmit);
    expect(flattenText(tree)).toContain("Grabando 0:00 / 9:00");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2_000);
    tree = renderTree(onSubmit);
    expect(flattenText(tree)).toContain("Grabando 0:02 / 9:00");

    findButton(tree, "Detener").props.onClick?.();
    tree = renderTree(onSubmit);

    expect(flattenText(tree)).toContain("Preescuchá antes de enviar");
    expect(flattenText(tree)).toContain("0:02");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();

    const firstSend = findButton(tree, "Enviar a transcripción");
    onSubmit.mockResolvedValueOnce(false);
    await firstSend.props.onClick?.();
    tree = renderTree(onSubmit);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toBeInstanceOf(Blob);
    expect(harness.states[0]).toBe("review");
    expect(harness.states[3]).not.toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(flattenText(tree)).toContain("No se pudo enviar el audio");

    const secondSend = findButton(tree, "Enviar a transcripción");
    onSubmit.mockResolvedValueOnce(true);
    await secondSend.props.onClick?.();
    tree = renderTree(onSubmit);

    expect(harness.states[0]).toBe("idle");
    expect(harness.states[3]).toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:youtube-audio");
    expect(flattenText(tree)).toContain("Audio enviado");
  });

  it("rechaza ventanas o pantallas antes de crear el grabador", async () => {
    const { video, audio, getDisplayMedia } = setupBrowser("window");
    const onSubmit = vi.fn(async (audio: Blob) => {
      void audio;
      return true;
    });
    let tree = renderTree(onSubmit);

    await findButton(
      tree,
      "Compartir pestaña y grabar audio",
    ).props.onClick?.();
    tree = renderTree(onSubmit);

    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(FlowMediaRecorder.instances).toHaveLength(0);
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(flattenText(tree)).toContain("Solo se puede grabar una pestaña");
  });

  it("detiene la grabación sola a los 9 minutos y no envía nada", async () => {
    setupBrowser();
    const onSubmit = vi.fn(async (audio: Blob) => {
      void audio;
      return true;
    });
    let tree = renderTree(onSubmit);

    await findButton(
      tree,
      "Compartir pestaña y grabar audio",
    ).props.onClick?.();
    vi.advanceTimersByTime(MAX_TAB_AUDIO_DURATION_MS);

    tree = renderTree(onSubmit);
    expect(flattenText(tree)).toContain("máximo de 9 minutos");
    expect(flattenText(tree)).toContain("9:00");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("descarta una grabación que supera los 4 MB sin preescucharla ni enviarla", async () => {
    const { createObjectURL } = setupBrowser();
    const onSubmit = vi.fn(async (audio: Blob) => {
      void audio;
      return true;
    });
    let tree = renderTree(onSubmit);

    await findButton(
      tree,
      "Compartir pestaña y grabar audio",
    ).props.onClick?.();
    const recorder = FlowMediaRecorder.instances[0]!;
    recorder.stop = vi.fn(() => {
      recorder.state = "inactive";
      recorder.ondataavailable?.({
        data: new Blob([new Uint8Array(MAX_TAB_AUDIO_BYTES + 1)], {
          type: TAB_AUDIO_MIME_TYPE,
        }),
      } as BlobEvent);
      recorder.onstop?.();
    });

    tree = renderTree(onSubmit);
    findButton(tree, "Detener").props.onClick?.();
    tree = renderTree(onSubmit);

    expect(flattenText(tree)).toContain("límite de 4 MB");
    expect(harness.states[0]).toBe("idle");
    expect(harness.states[3]).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("limpia tracks y grabador al desmontar durante la grabación", async () => {
    const { audio, video } = setupBrowser();
    const onSubmit = vi.fn(async (audio: Blob) => {
      void audio;
      return true;
    });
    const tree = renderTree(onSubmit);

    await findButton(
      tree,
      "Compartir pestaña y grabar audio",
    ).props.onClick?.();
    expect(FlowMediaRecorder.instances[0]?.state).toBe("recording");

    harness.runCleanups();

    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(FlowMediaRecorder.instances[0]?.state).toBe("inactive");
    expect(harness.states[3]).toBeNull();
  });

  it("detiene los tracks si el permiso se resuelve después de desmontar", async () => {
    const video = flowTrack("video", "browser");
    const audio = flowTrack("audio");
    let resolveStream: (stream: MediaStream) => void = () => {};
    const pending = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    const getDisplayMedia = vi.fn().mockReturnValue(pending);

    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
    vi.stubGlobal("MediaStream", FlowMediaStream);
    vi.stubGlobal("MediaRecorder", FlowMediaRecorder);
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(),
      revokeObjectURL: vi.fn(),
    });
    FlowMediaRecorder.instances = [];

    const onSubmit = vi.fn(async (audio: Blob) => {
      void audio;
      return true;
    });
    const tree = renderTree(onSubmit);
    const start = findButton(
      tree,
      "Compartir pestaña y grabar audio",
    ).props.onClick?.();
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);

    harness.runCleanups();
    resolveStream(new FlowMediaStream([video, audio]) as unknown as MediaStream);
    await start;

    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(FlowMediaRecorder.instances).toHaveLength(0);
  });
});