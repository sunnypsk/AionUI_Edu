import { randomUUID } from 'node:crypto';
import { link, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { media, runProcess, workspaceFile } from './media.js';
import { mediaSchemas } from '../types.js';

const inputFlags = [
  '-protocol_whitelist',
  'file,pipe',
  '-format_whitelist',
  'mov,matroska,webm,avi,mpeg,mpegts,mp3,wav,aac,flac,ogg,aiff,asf,flv,amr',
];
const encoder = (args: string[], signal: AbortSignal) =>
  runProcess(
    process.env.AIONUI_FFMPEG ?? 'ffmpeg',
    ['-nostdin', '-hide_banner', '-loglevel', 'error', '-n', '-threads', '2', ...inputFlags, ...args],
    signal
  );
export const videoExtension = /\.(mp4|m4v|mov|webm|mkv|avi)$/i;

async function probeMedia(file: string, signal: AbortSignal) {
  const raw = await runProcess(
    process.env.AIONUI_FFPROBE ?? 'ffprobe',
    [
      '-v',
      'error',
      ...inputFlags,
      '-show_entries',
      'format=duration:stream=codec_type,width,height:stream_disposition=attached_pic',
      '-of',
      'json',
      file,
    ],
    signal
  );
  const info = JSON.parse(raw) as {
    format?: { duration?: string };
    streams?: { codec_type: string; width?: number; height?: number; disposition?: { attached_pic?: number } }[];
  };
  const duration = Number(info.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('AUDIO_INVALID_FILE');
  const video = info.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  return {
    duration,
    hasAudio: !!info.streams?.some((s) => s.codec_type === 'audio'),
    hasVideo: !!video,
    width: video?.width,
    height: video?.height,
  };
}

/** Produce an audio-only asset, preserving the original source and bounding output size. */
export async function extractAudio(
  file: string,
  destination: string,
  signal: AbortSignal,
  maxBytes: number,
  preserveAudioOnly = false
) {
  const info = await probeMedia(file, signal);
  if (!info.hasAudio) throw new Error('AUDIO_NO_AUDIO_STREAM');
  if (preserveAudioOnly && !info.hasVideo) return false;
  if (info.duration > 5400) throw new Error('AUDIO_TRACK_TOO_LONG');
  await encoder(
    [
      '-i',
      file,
      '-map',
      '0:a:0',
      '-vn',
      '-map_metadata',
      '-1',
      '-ac',
      '2',
      '-ar',
      '44100',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-fs',
      String(maxBytes + 1),
      '-f',
      'mp3',
      destination,
    ],
    signal
  );
  const size = (await stat(destination)).size;
  if (size === 0) throw new Error('AUDIO_MEDIA_FAILED');
  if (size > maxBytes) throw new Error('AUDIO_FILE_TOO_LARGE');
  return true;
}

type Part = { type: 'text'; text: string } | { type: 'audio' | 'image'; data: string; mimeType: string };
const note = (value: unknown): Part => ({ type: 'text', text: JSON.stringify(value) });

/** Bounded inline MCP results. Binary content never enters the task store. */
export async function inspectMedia(
  workspace: string,
  name: keyof typeof mediaSchemas,
  args: unknown,
  signal: AbortSignal
): Promise<Part[]> {
  if (name === 'extract_audio') {
    const file = await workspaceFile(workspace, mediaSchemas.extract_audio.parse(args).path);
    const id = randomUUID();
    const relative = 'extracted-' + id + '.mp3';
    const tmp = path.join(workspace, '.extract-' + id + '.part');
    try {
      await extractAudio(file, tmp, signal, 256 * 1024 * 1024);
      signal.throwIfAborted();
      await link(tmp, path.join(workspace, relative));
      return [note({ path: relative, format: 'mp3' })];
    } finally {
      await rm(tmp, { force: true });
    }
  }
  const video = name === 'inspect_video' ? mediaSchemas.inspect_video.parse(args) : undefined;
  const input = video ?? mediaSchemas.listen_audio.parse(args);
  const file = await workspaceFile(workspace, input.path);
  const info = await probeMedia(file, signal);
  if (name === 'listen_audio' && !info.hasAudio) throw new Error('AUDIO_NO_AUDIO_STREAM');
  if (name === 'inspect_video' && !info.hasVideo) throw new Error('AUDIO_INVALID_FILE');
  if (video?.metadata_only) return [note(info)];
  const start = input.start;
  const end = Math.min(info.duration, start + input.duration);
  if (start >= end) throw new Error('AUDIO_RANGE_INVALID');
  const audio = info.hasAudio && (video?.audio ?? true);
  const parts: Part[] = [note({ ...info, start, end, audio })];
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aion-media-'));
  try {
    if (video) {
      for (let i = 0; i < video.frames; i++) {
        const time = start + ((end - start) * i) / video.frames;
        const frame = path.join(dir, i + '.jpg');
        await encoder(
          [
            '-ss',
            String(time),
            '-i',
            file,
            '-map',
            '0:V:0',
            '-frames:v',
            '1',
            '-vf',
            'scale=768:768:force_original_aspect_ratio=decrease',
            '-q:v',
            '4',
            frame,
          ],
          signal
        );
        const data = await readFile(frame).catch(() => undefined);
        if (!data?.length) continue;
        parts.push(note({ frameSecond: time }), {
          type: 'image',
          mimeType: 'image/jpeg',
          data: data.toString('base64'),
        });
      }
      if (parts.length === 1) throw new Error('AUDIO_MEDIA_FAILED');
    }
    if (audio) {
      const clip = path.join(dir, 'clip.mp3');
      await media.chunk(file, clip, start, end - start, signal);
      parts.push({ type: 'audio', mimeType: 'audio/mpeg', data: (await readFile(clip)).toString('base64') });
    }
    return parts;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
