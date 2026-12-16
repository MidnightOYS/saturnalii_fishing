import { pageGraphics, type GraphicsHeight } from './graphics';

export type PrologueHeight = GraphicsHeight | 720;

export function prologuePath(height: PrologueHeight) {
  return 'visual-v2/intro/prologue' + (height === 1080 ? '' : '-' + height) + '.mp4';
}

export function smallerPrologue(height: PrologueHeight): PrologueHeight | undefined {
  if (height === 2160) return 1440;
  if (height === 1440) return 1080;
  if (height === 1080) return 720;
}

// The streaming phone path must retain the user's playback gesture.
export function preferredPrologue(): PrologueHeight {
  const profile = pageGraphics();
  return profile.slow || matchMedia('(max-width:760px), (max-height:500px)').matches ? 720 : profile.height;
}

export async function selectPrologue(): Promise<PrologueHeight> {
  const max = preferredPrologue();
  if (max <= 1080) return max;
  const capabilities = navigator.mediaCapabilities;
  if (!capabilities?.decodingInfo) return 1080;
  // Match the actual H.264 High levels and frame rates. Never test by downloading video.
  for (const height of [2160, 1440] as const) {
    if (height > max) continue;
    const uhd = height === 2160;
    try {
      const result = await capabilities.decodingInfo({ type: 'file', video: {
        contentType: uhd ? 'video/mp4; codecs="avc1.640033"' : 'video/mp4; codecs="avc1.640032"',
        width: uhd ? 3840 : 2560, height, bitrate: uhd ? 7500000 : 4700000, framerate: 24,
      }});
      if (result.supported && result.smooth) return height;
    } catch { /* Try the next smaller profile. */ }
  }
  return 1080;
}
