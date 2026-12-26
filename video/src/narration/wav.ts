/** Minimal reader and writer for 16-bit mono PCM WAV, so clips can be measured and laid on a timeline with no tools. */

export interface Pcm { rate: number; samples: Float32Array }

export function readWav(bytes: Uint8Array): Pcm {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let o = 12;
  let rate = 0;
  let channels = 1;
  let bits = 16;
  let format = 1;
  while (o + 8 <= bytes.byteLength) {
    const size = v.getUint32(o + 4, true);
    if (tag(o) === 'fmt ') {
      format = v.getUint16(o + 8, true);
      channels = v.getUint16(o + 10, true);
      rate = v.getUint32(o + 12, true);
      bits = v.getUint16(o + 22, true);
    } else if (tag(o) === 'data') {
      if (format !== 1 || bits !== 16) throw new Error('only 16-bit PCM WAV is supported');
      const n = Math.floor(Math.min(size, bytes.byteLength - o - 8) / 2 / channels);
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = v.getInt16(o + 8 + i * 2 * channels, true) / 32768;
      return { rate, samples };
    }
    o += 8 + size + (size % 2);
  }
  throw new Error('WAV has no data');
}

export function writeWav(pcm: Pcm): Uint8Array {
  const n = pcm.samples.length;
  const out = new Uint8Array(44 + n * 2);
  const v = new DataView(out.buffer);
  const put = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, pcm.rate, true); v.setUint32(28, pcm.rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  put(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm.samples[i])) * 32767, true);
  return out;
}

export const seconds = (pcm: Pcm) => pcm.samples.length / pcm.rate;

/** Lay clips on one track of `total` seconds, each starting at its time. All clips must share one sample rate. */
export function mix(clips: { start: number; pcm: Pcm }[], total: number): Pcm {
  const rate = clips[0].pcm.rate;
  const samples = new Float32Array(Math.ceil(total * rate));
  for (const c of clips) {
    if (c.pcm.rate !== rate) throw new Error('clips have different sample rates');
    const at = Math.round(c.start * rate);
    for (let i = 0; i < c.pcm.samples.length && at + i < samples.length; i++) samples[at + i] += c.pcm.samples[i];
  }
  return { rate, samples };
}
