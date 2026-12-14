import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_TAB_AUDIO_BYTES,
  MAX_TAB_AUDIO_DURATION_MS,
  TAB_AUDIO_BITS_PER_SECOND,
  TAB_AUDIO_MIME_TYPE,
  YouTubeTabCapture,
  createTabAudioRecorder,
  formatAudioSize,
  formatCaptureTime,
  getTabAudioStopReason,
  getYouTubeWatchUrl,
  isTabAudioCaptureSupported,
  requestTabAudioStream,
  validateTabAudio,
  type TabAudioRecorderConstructor,
} from "./youtube-tab-capture";

type FakeTrack = {
  kind: "audio" | "video";
  stop: ReturnType<typeof vi.fn>;
  getSettings: () => { displaySurface?: string };
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  readyState: string;
};

function fakeTrack(
  kind: "audio" | "video",
  displaySurface?: string,
): FakeTrack {
  return {
    kind,
    stop: vi.fn(),
    getSettings: () => (displaySurface ? { displaySurface } : {}),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    readyState: "live",
  };
}

function fakeStream(tracks: FakeTrack[]) {
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((track) => track.kind === "audio"),
    getVideoTracks: () => tracks.filter((track) => track.kind === "video"),
  } as unknown as MediaStream;
}

function renderCapture({
  videoId = "dQw4w9WgXcQ",
  disabled = false,
}: {
  videoId?: string;
  disabled?: boolean;
} = {}) {
  return renderToStaticMarkup(
    <YouTubeTabCapture
      videoId={videoId}
      onSubmit={async () => true}
      disabled={disabled}
    />,
  );
}

describe("youtube tab capture: identificador y enlace", () => {
  it("normaliza y valida el ID antes de armar el enlace", () => {
    expect(getYouTubeWatchUrl(" dQw4w9WgXcQ ")).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );
    for (const invalid of [
      "",
      "abc",
      "dQw4w9WgXc",
      "dQw4w9WgXcQQ",
      "dQw4w9WgXc!",
      "https://youtu.be/dQw4w9WgXcQ",
    ]) {
      expect(getYouTubeWatchUrl(invalid)).toBeNull();
    }
  });

  it("abre YouTube en otra pestaña y muestra instrucciones, privacidad y límites", () => {
    const html = renderCapture();

    expect(html).toContain("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("Abrir video en YouTube");
    expect(html).toContain("pausalo en 0:00, después de los anuncios");
    expect(html).toContain("Compartir audio de la pestaña");
    expect(html).toContain("nunca el micrófono ni el video");
    expect(html).toContain("Chrome o Edge");
    expect(html).toContain("Firefox y Safari");
    expect(html).toContain("Máximo 4 MB o 9 minutos");
    expect(html).toContain("nunca se envía un audio parcial");
    expect(html).toContain("Compartir pestaña y grabar audio");
    expect(html).not.toContain("Enviar a transcripción");
    expect(html).not.toContain("Preescuchá antes de enviar");
    expect(html).not.toContain('disabled=""');
  });

  it("no ofrece captura cuando el ID es inválido", () => {
    const html = renderCapture({ videoId: "invalido" });

    expect(html).toContain("No pudimos validar el identificador");
    expect(html).not.toContain("youtube.com/watch");
    expect(html).not.toContain("Compartir pestaña");
  });

  it("respeta disabled sin ocultar el enlace al video", () => {
    const html = renderCapture({ disabled: true });

    expect(html).toContain("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(html).toContain('disabled=""');
  });
});

describe("youtube tab capture: límites y validación", () => {
  it("detiene por bytes o por tiempo y formatea el reloj", () => {
    expect(
      getTabAudioStopReason(MAX_TAB_AUDIO_BYTES, MAX_TAB_AUDIO_DURATION_MS - 1),
    ).toBeNull();
    expect(getTabAudioStopReason(MAX_TAB_AUDIO_BYTES + 1, 0)).toBe("size");
    expect(getTabAudioStopReason(0, MAX_TAB_AUDIO_DURATION_MS)).toBe("time");

    expect(formatCaptureTime(0)).toBe("0:00");
    expect(formatCaptureTime(65_000)).toBe("1:05");
    expect(formatCaptureTime(MAX_TAB_AUDIO_DURATION_MS)).toBe("9:00");
    expect(formatCaptureTime(MAX_TAB_AUDIO_DURATION_MS + 60_000)).toBe("9:00");
  });

  it("acepta solo WebM de audio entre 1 segundo y 9 minutos, hasta 4 MB", () => {
    const audio = new Blob([new Uint8Array([1, 2, 3])], {
      type: TAB_AUDIO_MIME_TYPE,
    });
    expect(validateTabAudio(audio, 1_500)).toEqual({ ok: true });

    expect(validateTabAudio(new Blob([], { type: TAB_AUDIO_MIME_TYPE }), 1_500).ok).toBe(
      false,
    );
    expect(
      validateTabAudio(
        new Blob([new Uint8Array(MAX_TAB_AUDIO_BYTES + 1)], {
          type: TAB_AUDIO_MIME_TYPE,
        }),
        1_500,
      ).ok,
    ).toBe(false);
    expect(
      validateTabAudio(
        new Blob([new Uint8Array([1])], { type: "audio/mp4" }),
        1_500,
      ).ok,
    ).toBe(false);
    expect(validateTabAudio(audio, 999).ok).toBe(false);
    expect(
      validateTabAudio(audio, MAX_TAB_AUDIO_DURATION_MS + 1).ok,
    ).toBe(false);
  });

  it("describe el tamaño con unidades legibles", () => {
    expect(formatAudioSize(500)).toBe("500 B");
    expect(formatAudioSize(1_500)).toBe("1.5 kB");
    expect(formatAudioSize(3_240_000)).toBe("3.24 MB");
  });
});

describe("youtube tab capture: flujo de permisos y validación de la pestaña", () => {
  it("acepta una pestaña con audio, descarta el video y nunca pide micrófono", async () => {
    const video = fakeTrack("video", "browser");
    const audio = fakeTrack("audio");
    const getDisplayMedia = vi.fn().mockResolvedValue(fakeStream([video, audio]));
    const getUserMedia = vi.fn();
    const devices = { getDisplayMedia, getUserMedia };

    const result = await requestTabAudioStream(devices, (tracks) =>
      fakeStream(tracks as unknown as FakeTrack[]),
    );

    expect(getDisplayMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        video: true,
        audio: true,
        selfBrowserSurface: "exclude",
        surfaceSwitching: "exclude",
        systemAudio: "exclude",
      }),
    );
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(audio.stop).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Se esperaba una pestaña válida.");
    expect(result.stream.getVideoTracks()).toHaveLength(0);
    expect(result.stream.getAudioTracks()).toEqual([audio]);
  });

  it("rechaza ventanas y pantallas completas y libera todos los tracks", async () => {
    for (const displaySurface of ["window", "monitor"]) {
      const video = fakeTrack("video", displaySurface);
      const audio = fakeTrack("audio");
      const getDisplayMedia = vi.fn().mockResolvedValue(fakeStream([video, audio]));

      const result = await requestTabAudioStream({ getDisplayMedia });

      expect(result).toMatchObject({ ok: false, code: "not-tab" });
      expect(video.stop).toHaveBeenCalledTimes(1);
      expect(audio.stop).toHaveBeenCalledTimes(1);
    }
  });

  it("rechaza una pestaña sin audio compartido", async () => {
    const video = fakeTrack("video", "browser");
    const getDisplayMedia = vi.fn().mockResolvedValue(fakeStream([video]));

    const result = await requestTabAudioStream({ getDisplayMedia });

    expect(result).toMatchObject({ ok: false, code: "no-audio" });
    expect(video.stop).toHaveBeenCalledTimes(1);
  });

  it("rechaza una superficie sin datos de pestaña", async () => {
    const video = fakeTrack("video");
    const audio = fakeTrack("audio");
    const getDisplayMedia = vi.fn().mockResolvedValue(fakeStream([video, audio]));

    const result = await requestTabAudioStream({ getDisplayMedia });

    expect(result).toMatchObject({ ok: false, code: "not-tab" });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(audio.stop).toHaveBeenCalledTimes(1);
  });

  it("distingue permiso cancelado de error de compatibilidad", async () => {
    const denied = await requestTabAudioStream({
      getDisplayMedia: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("denied"), { name: "NotAllowedError" }),
        ),
    });
    expect(denied).toMatchObject({ ok: false, code: "denied" });

    const unsupported = await requestTabAudioStream({
      getDisplayMedia: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("unsupported"), { name: "NotSupportedError" }),
        ),
    });
    expect(unsupported).toMatchObject({ ok: false, code: "unsupported" });

    const unavailable = await requestTabAudioStream(
      {} as Pick<MediaDevices, "getDisplayMedia">,
    );
    expect(unavailable).toMatchObject({ ok: false, code: "unsupported" });
  });

  it("si falla la creación del stream de audio, detiene la captura original", async () => {
    const video = fakeTrack("video", "browser");
    const audio = fakeTrack("audio");
    const getDisplayMedia = vi.fn().mockResolvedValue(fakeStream([video, audio]));

    const result = await requestTabAudioStream({ getDisplayMedia }, () => {
      throw new Error("boom");
    });

    expect(result).toMatchObject({ ok: false, code: "error" });
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(audio.stop).toHaveBeenCalledTimes(1);
  });
});

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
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
    FakeMediaRecorder.instances.push(this);
  }

  start = vi.fn();
  stop = vi.fn();
}

describe("youtube tab capture: grabador", () => {
  it("configura audio WebM/Opus a 48 kbps y sin video", () => {
    FakeMediaRecorder.instances = [];
    const stream = fakeStream([fakeTrack("audio")]);
    const recorder = createTabAudioRecorder(
      stream,
      FakeMediaRecorder as unknown as TabAudioRecorderConstructor,
    );

    expect(recorder).toBe(FakeMediaRecorder.instances[0]);
    expect(FakeMediaRecorder.instances[0]?.options).toEqual({
      mimeType: TAB_AUDIO_MIME_TYPE,
      audioBitsPerSecond: TAB_AUDIO_BITS_PER_SECOND,
    });
    expect(FakeMediaRecorder.instances[0]?.stream).toBe(stream);
  });

  it("rechaza streams con video", () => {
    const stream = fakeStream([fakeTrack("audio"), fakeTrack("video")]);

    expect(() =>
      createTabAudioRecorder(
        stream,
        FakeMediaRecorder as unknown as TabAudioRecorderConstructor,
      ),
    ).toThrow(/solo de audio/);
  });

  it("rechaza navegadores sin audio WebM/Opus", () => {
    class UnsupportedRecorder {
      static isTypeSupported = () => false;
    }
    const stream = fakeStream([fakeTrack("audio")]);

    expect(() =>
      createTabAudioRecorder(
        stream,
        UnsupportedRecorder as unknown as TabAudioRecorderConstructor,
      ),
    ).toThrow(/Chrome o Edge/);
  });

  it("detecta soporte solo con getDisplayMedia y WebM/Opus disponibles", () => {
    const mediaDevices = { getDisplayMedia: vi.fn() };

    expect(
      isTabAudioCaptureSupported({
        mediaDevices,
        RecorderCtor:
          FakeMediaRecorder as unknown as TabAudioRecorderConstructor,
      }),
    ).toBe(true);
    expect(
      isTabAudioCaptureSupported({
        mediaDevices: null,
        RecorderCtor:
          FakeMediaRecorder as unknown as TabAudioRecorderConstructor,
      }),
    ).toBe(false);
    expect(
      isTabAudioCaptureSupported({
        mediaDevices,
        RecorderCtor: {
          isTypeSupported: () => false,
        } as unknown as TabAudioRecorderConstructor,
      }),
    ).toBe(false);
  });
});