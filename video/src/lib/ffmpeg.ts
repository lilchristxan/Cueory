/** ffmpeg argument lists, built as plain data so they can be tested without running ffmpeg. */

export interface Format { width: number; height: number; fps: number }

/** Put the narration on a silent video without re-encoding the picture. */
export function muxArgs(video: string, audio: string, out: string): string[] {
  return ['-y', '-loglevel', 'error', '-i', video, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out];
}

/** Append an already approved outro file: both parts are brought to one size and rate, then joined. */
export function outroArgs(main: string, outro: string, f: Format, out: string): string[] {
  const v = (i: number) => `[${i}:v]scale=${f.width}:${f.height}:force_original_aspect_ratio=decrease,pad=${f.width}:${f.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${f.fps},format=yuv420p[v${i}]`;
  const a = (i: number) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`;
  const filter = `${v(0)};${v(1)};${a(0)};${a(1)};[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]`;
  return ['-y', '-loglevel', 'error', '-i', main, '-i', outro, '-filter_complex', filter, '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out];
}
