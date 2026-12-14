import "server-only";

import { deflateSync } from "node:zlib";
import { isIP } from "node:net";
import { getContentDetail } from "@/lib/supabase/repository";
import { listMcpConnections } from "@/lib/mcp/content";
import { getContentPreviewAssets, type ContentPreviewAsset } from "@/lib/content-media";
import type { EncodedPacket } from "mediabunny";
import type { ContentItem } from "@/lib/types";

const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
const MAX_FRAME_EDGE = 360;
const MIN_FRAME_EDGE = 180;
const MAX_FRAME_BYTES = 240_000;
const MAX_TOTAL_FRAME_BYTES = 900_000;
const FETCH_TIMEOUT_MS = 12_000;
const DECODE_DEADLINE_MS = 20_000;
const MAX_PACKETS_PER_FRAME = 240;
const MAX_NAL_BYTES = 1024 * 1024;
const MAX_FRAME_DIMENSION = 4096;

const ALLOWED_MEDIA_HOSTS = [
  "cdninstagram.com",
  "fbcdn.net",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokv.com",
  "tiktokv.us",
  "googlevideo.com",
] as const;

export type McpImageContent = {
  type: "image";
  data: string;
  mimeType: string;
};

type RawFrame = {
  yPlane: Uint8Array;
  uPlane: Uint8Array;
  vPlane: Uint8Array;
  stride: number;
  width: number;
  height: number;
  rotation?: number;
};

type VideoFramesDeps = {
  fetchVideo?: (url: string, deadline: number) => Promise<Buffer>;
  decodeFrames?: (bytes: Buffer, deadline: number) => Promise<RawFrame[]>;
};

type DecoderFrameSink = {
  last: RawFrame | null;
};

type H264DecoderInstance = {
  decode(nal: Uint8Array): void;
  closeFrame(ptr: number): void;
  release(): void;
};

type H264DecoderConstructor = new (
  wasmModule: unknown,
  onPictureReady: (
    output: { ptr: number; yPlane: Uint8Array; uPlane: Uint8Array; vPlane: Uint8Array; stride: number },
    width: number,
    height: number,
  ) => void,
) => H264DecoderInstance;

type DecoderRuntime = {
  H264Decoder: H264DecoderConstructor;
  wasmModule: unknown;
};

let decoderRuntimePromise: Promise<DecoderRuntime> | null = null;
let decodeQueue: Promise<unknown> = Promise.resolve();

function isVideoAsset(asset: ContentPreviewAsset) {
  if (asset.mediaType?.toUpperCase().includes("VIDEO")) return true;

  const url = asset.mediaUrl?.toLowerCase() ?? "";
  return /\.(mp4|mov|webm)(?:[?#]|$)/.test(url);
}

function looksLikeVideoUrl(value: string) {
  return /\.(mp4|mov|webm)(?:[?#]|$)/i.test(value);
}

/**
 * Only direct media files hosted on the platforms' public media CDNs are
 * allowed. This blocks arbitrary internal hosts, IP literals, redirects and
 * credentials before any request is made.
 */
export function isAllowedMediaUrl(value: string) {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.port) return false;
  if (url.hash) return false;

  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

  if (!host || isIP(host) !== 0) return false;
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home")) {
    return false;
  }

  const allowed = ALLOWED_MEDIA_HOSTS.some(
    (domain) => host === domain || host.endsWith("." + domain),
  );

  if (!allowed) return false;
  if (host === "googlevideo.com" || host.endsWith(".googlevideo.com")) {
    return url.pathname === "/videoplayback";
  }

  return true;
}

function directVideoUrl(item: ContentItem) {
  const assets = getContentPreviewAssets(item);

  for (const asset of assets) {
    if (!asset.mediaUrl || !isAllowedMediaUrl(asset.mediaUrl)) continue;
    if (isVideoAsset(asset)) return asset.mediaUrl;
  }

  if (item.mediaUrl && isAllowedMediaUrl(item.mediaUrl) && looksLikeVideoUrl(item.mediaUrl)) {
    return item.mediaUrl;
  }

  return null;
}

function isVideoMimeType(value: string) {
  return value.startsWith("video/") || value === "application/octet-stream";
}

async function fetchBoundedVideo(url: string, deadline: number) {
  const remaining = Math.min(FETCH_TIMEOUT_MS, deadline - Date.now());

  if (remaining < 500) {
    throw new Error("Se agoto el tiempo disponible para descargar el video.");
  }

  let response: Response;

  try {
    response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      headers: {
        Accept: "video/mp4,video/quicktime,video/webm,application/octet-stream",
      },
      signal: AbortSignal.timeout(remaining),
    });
  } catch {
    throw new Error("No se pudo descargar el video para obtener fotogramas.");
  }

  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("No se pudo descargar el video para obtener fotogramas.");
  }

  const mimeType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";

  if (!isVideoMimeType(mimeType)) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("La respuesta del CDN no es un video compatible.");
  }

  const declaredSize = Number(response.headers.get("content-length"));

  if (Number.isFinite(declaredSize) && declaredSize > MAX_VIDEO_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("El video supera el limite de 20 MiB.");
  }

  const reader = response.body?.getReader();

  if (!reader) {
    throw new Error("El video no contiene datos.");
  }

  const chunks: Buffer[] = [];
  let total = 0;

  try {
    for (;;) {
      if (Date.now() > deadline) {
        throw new Error("Se agoto el tiempo disponible para descargar el video.");
      }

      const { done, value } = await reader.read().catch(() => {
        throw new Error("Se interrumpio la descarga del video.");
      });

      if (done) break;

      total += value.byteLength;

      if (total > MAX_VIDEO_BYTES) {
        throw new Error("El video supera el limite de 20 MiB.");
      }

      chunks.push(Buffer.from(value));
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }

  if (total === 0) {
    throw new Error("El archivo de video esta vacio.");
  }

  return Buffer.concat(chunks, total);
}

function toBytes(value: AllowSharedBufferSource) {
  if (value instanceof Uint8Array) return value;

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }

  return new Uint8Array(value);
}

export function parseAvcConfig(description: AllowSharedBufferSource) {
  const data = toBytes(description);

  if (data.length < 7 || data[0] !== 1) return null;

  const lengthSize = (data[4] & 3) + 1;
  let offset = 5;
  const sps: Uint8Array[] = [];
  const pps: Uint8Array[] = [];

  if (offset >= data.length) return null;

  const spsCount = data[offset++] & 31;

  for (let index = 0; index < spsCount; index++) {
    if (offset + 2 > data.length) return null;

    const length = (data[offset] << 8) | data[offset + 1];
    offset += 2;

    if (length <= 0 || offset + length > data.length) return null;
    sps.push(data.slice(offset, offset + length));
    offset += length;
  }

  if (offset >= data.length) return null;

  const ppsCount = data[offset++];

  for (let index = 0; index < ppsCount; index++) {
    if (offset + 2 > data.length) return null;

    const length = (data[offset] << 8) | data[offset + 1];
    offset += 2;

    if (length <= 0 || offset + length > data.length) return null;
    pps.push(data.slice(offset, offset + length));
    offset += length;
  }

  if (sps.length === 0 || pps.length === 0) return null;

  return { lengthSize, sps, pps };
}

function splitLengthPrefixedNalUnits(data: Uint8Array, lengthSize: number) {
  const nalUnits: Uint8Array[] = [];
  let offset = 0;

  while (offset + lengthSize <= data.length) {
    let length = 0;

    for (let index = 0; index < lengthSize; index++) {
      length = (length << 8) | data[offset + index];
    }

    offset += lengthSize;

    if (length <= 0 || offset + length > data.length) return null;

    nalUnits.push(data.subarray(offset, offset + length));
    offset += length;
  }

  return nalUnits.length > 0 ? nalUnits : null;
}

function splitAnnexBNalUnits(data: Uint8Array) {
  const nalUnits: Uint8Array[] = [];
  let start = -1;
  let offset = 0;

  while (offset + 3 <= data.length) {
    const threeByteStartCode = data[offset] === 0 && data[offset + 1] === 0 && data[offset + 2] === 1;
    const fourByteStartCode = offset + 4 <= data.length
      && data[offset] === 0
      && data[offset + 1] === 0
      && data[offset + 2] === 0
      && data[offset + 3] === 1;

    if (!threeByteStartCode && !fourByteStartCode) {
      offset++;
      continue;
    }

    if (start >= 0 && offset > start) {
      nalUnits.push(data.subarray(start, offset));
    }

    offset += fourByteStartCode ? 4 : 3;
    start = offset;
  }

  if (start >= 0 && start < data.length) {
    nalUnits.push(data.subarray(start));
  }

  return nalUnits;
}

function splitAvcPacket(data: Uint8Array, lengthSize: number) {
  // Mediabunny normalizes AVC packets to the canonical length-prefixed form,
  // but the codec registry also allows Annex B access units.
  return splitLengthPrefixedNalUnits(data, lengthSize) ?? splitAnnexBNalUnits(data);
}

function annexB(nalUnit: Uint8Array) {
  const startCode = new Uint8Array([0, 0, 0, 1]);
  const output = new Uint8Array(startCode.length + nalUnit.length);
  output.set(startCode);
  output.set(nalUnit, startCode.length);
  return output;
}

async function loadDecoderRuntime(): Promise<DecoderRuntime> {
  if (decoderRuntimePromise) return decoderRuntimePromise;

  decoderRuntimePromise = (async () => {
    if (typeof WebAssembly === "undefined") {
      throw new Error("Este runtime no soporta WebAssembly para decodificar video.");
    }

    const globalScope = globalThis as typeof globalThis & {
      self?: unknown;
      location?: { href?: unknown };
    };

    if (!globalScope.self) {
      Object.defineProperty(globalScope, "self", {
        value: globalScope,
        configurable: true,
      });
    }

    if (!globalScope.location || typeof globalScope.location.href !== "string") {
      Object.defineProperty(globalScope, "location", {
        value: { href: "file:///contentos-video-frames" },
        configurable: true,
      });
    }

    // The decoder is an Emscripten module that expects worker globals. The
    // wasm binary is embedded in the module, so no host binary or file is used.
    // @ts-expect-error - the package ships no declarations for these deep modules.
    const libavModule = (await import("@gfld/compositor-ffmpeg-h264/dist/libav-h264.js")) as {
      default: (options?: { printErr?: () => void }) => Promise<unknown>;
    };
    // @ts-expect-error - the package ships no declarations for these deep modules.
    const decoderModule = (await import("@gfld/compositor-ffmpeg-h264/dist/H264Decoder.js")) as {
      H264Decoder: H264DecoderConstructor;
    };

    const wasmModule = await libavModule.default({ printErr: () => undefined });

    return { H264Decoder: decoderModule.H264Decoder, wasmModule };
  })().catch((error) => {
    decoderRuntimePromise = null;
    throw error;
  });

  return decoderRuntimePromise;
}

function withDecodeLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = decodeQueue.then(operation, operation);
  decodeQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function frameFromSink(
  sink: DecoderFrameSink,
  output: { yPlane: Uint8Array; uPlane: Uint8Array; vPlane: Uint8Array; stride: number },
  width: number,
  height: number,
) {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return;
  if (width <= 0 || height <= 0 || width > MAX_FRAME_DIMENSION || height > MAX_FRAME_DIMENSION) return;
  if (output.stride < width) return;
  if (output.yPlane.length < height * output.stride) return;

  const chromaStride = Math.floor(output.stride / 2);
  const chromaHeight = Math.ceil(height / 2);

  if (chromaStride <= 0) return;
  if (output.uPlane.length < chromaStride * chromaHeight) return;
  if (output.vPlane.length < chromaStride * chromaHeight) return;

  sink.last = {
    yPlane: output.yPlane,
    uPlane: output.uPlane,
    vPlane: output.vPlane,
    stride: output.stride,
    width,
    height,
  };
}

async function decodeVideoFrames(bytes: Buffer, deadline: number): Promise<RawFrame[]> {
  return withDecodeLock(async () => {
    const { Input, BufferSource, MP4, QTFF, WEBM, EncodedPacketSink } = await import("mediabunny");
    const input = new Input({
      source: new BufferSource(bytes),
      formats: [MP4, QTFF, WEBM],
    });

    try {
      const track = await input.getPrimaryVideoTrack();

      if (!track) {
        throw new Error("El archivo no contiene una pista de video.");
      }

      const codec = await track.getCodec();

      if (codec !== "avc") {
        throw new Error("El video no usa H.264; no se puede decodificar localmente.");
      }

      const decoderConfig = await track.getDecoderConfig();
      const description = decoderConfig?.description;

      if (!description) {
        throw new Error("El video no incluye la configuracion H.264 necesaria.");
      }

      const avc = parseAvcConfig(description);

      if (!avc) {
        throw new Error("La configuracion H.264 del video no es valida.");
      }

      const sink = new EncodedPacketSink(track);
      const computedDuration = await input.computeDuration().catch(() => 0);
      const lastPacket = await sink.getPacket(Infinity, { metadataOnly: true });
      const fallbackDuration = lastPacket ? lastPacket.timestamp + lastPacket.duration : 0;
      const duration = Number.isFinite(computedDuration) && computedDuration > 0
        ? computedDuration
        : fallbackDuration;

      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error("No se pudo determinar la duracion del video.");
      }

      const endPadding = Math.min(0.25, duration * 0.05);
      const targets = [0, duration / 2, Math.max(0, duration - endPadding)];
      const rotation = await track.getRotation().catch(() => 0);
      const runtime = await loadDecoderRuntime();
      const frames: RawFrame[] = [];

      for (const target of targets) {
        if (Date.now() > deadline) {
          throw new Error("Se agoto el tiempo disponible para decodificar el video.");
        }

        const keyPacket = (await sink.getKeyPacket(target, { verifyKeyPackets: true }))
          ?? (await sink.getFirstKeyPacket());

        if (!keyPacket) continue;

        const captured: DecoderFrameSink = { last: null };
        let decoderRef: H264DecoderInstance | null = null;
        const decoder = new runtime.H264Decoder(runtime.wasmModule, (output, width, height) => {
          frameFromSink(captured, output, width, height);

          // The decoder keeps the frame buffer until it is explicitly closed.
          if (typeof output.ptr === "number" && output.ptr > 0) {
            decoderRef?.closeFrame(output.ptr);
          }
        });
        decoderRef = decoder;

        try {
          for (const sps of avc.sps) decoder.decode(annexB(sps));
          for (const pps of avc.pps) decoder.decode(annexB(pps));

          let packet: EncodedPacket | null = keyPacket;
          let packets = 0;
          let reachedTarget = false;

          while (packet && packets < MAX_PACKETS_PER_FRAME) {
            const nalUnits = splitAvcPacket(packet.data, avc.lengthSize);

            if (nalUnits.length === 0) {
              throw new Error("No se pudo leer el flujo H.264 del video.");
            }

            for (const nalUnit of nalUnits) {
              if (nalUnit.byteLength > MAX_NAL_BYTES) {
                throw new Error("El video contiene una unidad H.264 demasiado grande para decodificar.");
              }

              decoder.decode(annexB(nalUnit));
            }

            packets++;

            if (packet.timestamp >= target) {
              reachedTarget = true;
              break;
            }

            if (Date.now() > deadline) {
              throw new Error("Se agoto el tiempo disponible para decodificar el video.");
            }

            packet = await sink.getNextPacket(packet);
          }

          if (!reachedTarget) {
            throw new Error("No se pudo alcanzar uno de los fotogramas solicitados.");
          }
        } finally {
          decoder.release();
        }

        if (captured.last) {
          frames.push({ ...captured.last, rotation });
        }
      }

      return frames;
    } finally {
      input.dispose();
    }
  });
}

function yuvToRgb(frame: RawFrame) {
  const { width, height, stride, yPlane, uPlane, vPlane } = frame;
  const chromaStride = Math.floor(stride / 2);
  const rgb = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y++) {
    const yRow = y * stride;
    const chromaRow = Math.floor(y / 2) * chromaStride;

    for (let x = 0; x < width; x++) {
      const yValue = yPlane[yRow + x] ?? 16;
      const uValue = uPlane[chromaRow + Math.floor(x / 2)] ?? 128;
      const vValue = vPlane[chromaRow + Math.floor(x / 2)] ?? 128;
      const c = yValue - 16;
      const d = uValue - 128;
      const e = vValue - 128;
      const red = Math.max(0, Math.min(255, (298 * c + 409 * e + 128) >> 8));
      const green = Math.max(0, Math.min(255, (298 * c - 100 * d - 208 * e + 128) >> 8));
      const blue = Math.max(0, Math.min(255, (298 * c + 516 * d + 128) >> 8));
      const offset = (y * width + x) * 3;
      rgb[offset] = red;
      rgb[offset + 1] = green;
      rgb[offset + 2] = blue;
    }
  }

  return rgb;
}

function rotateRgb(rgb: Buffer, width: number, height: number, rotation: number) {
  if (rotation !== 90 && rotation !== 180 && rotation !== 270) {
    return { rgb, width, height };
  }

  const rotated = Buffer.alloc(rgb.length);
  const rotatedWidth = rotation === 180 ? width : height;
  const rotatedHeight = rotation === 180 ? height : width;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sourceOffset = (y * width + x) * 3;
      let targetX: number;
      let targetY: number;

      if (rotation === 90) {
        targetX = height - 1 - y;
        targetY = x;
      } else if (rotation === 180) {
        targetX = width - 1 - x;
        targetY = height - 1 - y;
      } else {
        targetX = y;
        targetY = width - 1 - x;
      }

      const targetOffset = (targetY * rotatedWidth + targetX) * 3;
      rotated[targetOffset] = rgb[sourceOffset] ?? 0;
      rotated[targetOffset + 1] = rgb[sourceOffset + 1] ?? 0;
      rotated[targetOffset + 2] = rgb[sourceOffset + 2] ?? 0;
    }
  }

  return { rgb: rotated, width: rotatedWidth, height: rotatedHeight };
}

function resizeRgb(rgb: Buffer, width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));

  if (scale >= 1) return { rgb, width, height };

  const nextWidth = Math.max(1, Math.round(width * scale));
  const nextHeight = Math.max(1, Math.round(height * scale));
  const resized = Buffer.alloc(nextWidth * nextHeight * 3);

  for (let y = 0; y < nextHeight; y++) {
    const sourceYStart = Math.floor((y * height) / nextHeight);
    const sourceYEnd = Math.max(sourceYStart + 1, Math.floor(((y + 1) * height) / nextHeight));

    for (let x = 0; x < nextWidth; x++) {
      const sourceXStart = Math.floor((x * width) / nextWidth);
      const sourceXEnd = Math.max(sourceXStart + 1, Math.floor(((x + 1) * width) / nextWidth));
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;

      for (let sourceY = sourceYStart; sourceY < sourceYEnd; sourceY++) {
        for (let sourceX = sourceXStart; sourceX < sourceXEnd; sourceX++) {
          const offset = (sourceY * width + sourceX) * 3;
          red += rgb[offset] ?? 0;
          green += rgb[offset + 1] ?? 0;
          blue += rgb[offset + 2] ?? 0;
          count++;
        }
      }

      const offset = (y * nextWidth + x) * 3;
      resized[offset] = Math.round(red / count);
      resized[offset + 1] = Math.round(green / count);
      resized[offset + 2] = Math.round(blue / count);
    }
  }

  return { rgb: resized, width: nextWidth, height: nextHeight };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let index = 0; index < 256; index++) {
    let value = index;

    for (let bit = 0; bit < 8; bit++) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    }

    table[index] = value >>> 0;
  }

  return table;
})();

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;

  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(rgb: Buffer, width: number, height: number) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const rowLength = width * 3 + 1;
  const raw = Buffer.alloc(rowLength * height);

  for (let y = 0; y < height; y++) {
    raw[y * rowLength] = 0;
    rgb.copy(raw, y * rowLength + 1, y * width * 3, (y + 1) * width * 3);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function encodeFrame(frame: RawFrame) {
  const rotated = rotateRgb(yuvToRgb(frame), frame.width, frame.height, frame.rotation ?? 0);
  let edge = MAX_FRAME_EDGE;
  let png: Buffer | null = null;

  while (edge >= MIN_FRAME_EDGE) {
    const resized = resizeRgb(rotated.rgb, rotated.width, rotated.height, edge);
    const candidate = encodePng(resized.rgb, resized.width, resized.height);

    if (candidate.length <= MAX_FRAME_BYTES) {
      png = candidate;
      break;
    }

    edge = Math.floor(edge * 0.75);
  }

  if (!png) {
    throw new Error("No se pudo reducir un fotograma dentro del limite de salida.");
  }

  return png;
}

function toMcpImages(frames: RawFrame[]): McpImageContent[] {
  if (frames.length !== 3) {
    throw new Error("No se pudieron extraer los tres fotogramas reales.");
  }

  const images: McpImageContent[] = [];
  let total = 0;

  for (const frame of frames) {
    const png = encodeFrame(frame);
    total += png.length;

    if (total > MAX_TOTAL_FRAME_BYTES) {
      throw new Error("La evidencia visual supera el limite de salida.");
    }

    images.push({
      type: "image",
      data: png.toString("base64"),
      mimeType: "image/png",
    });
  }

  return images;
}

export async function getVideoFrames(
  contentId: string,
  deps: VideoFramesDeps = {},
): Promise<McpImageContent[]> {
  const detail = await getContentDetail(contentId);

  if (!detail) {
    throw new Error("No se encontro el contenido solicitado.");
  }

  if (detail.item.connectionId) {
    const connections = await listMcpConnections();

    if (!connections.some((connection) => connection.id === detail.item.connectionId)) {
      throw new Error("La cuenta solicitada no existe o no esta activa.");
    }
  }

  const mediaUrl = directVideoUrl(detail.item);

  if (!mediaUrl) {
    throw new Error("El contenido no tiene un archivo de video directo accesible en un CDN permitido.");
  }

  const deadline = Date.now() + DECODE_DEADLINE_MS;
  const fetchVideo = deps.fetchVideo ?? fetchBoundedVideo;
  const decodeFrames = deps.decodeFrames ?? decodeVideoFrames;
  const bytes = await fetchVideo(mediaUrl, deadline);
  const frames = await decodeFrames(bytes, deadline);

  return toMcpImages(frames.slice(0, 3));
}
