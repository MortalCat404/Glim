import { lstat, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { mediaExtensions } from '@glim/storage'
import { execa } from 'execa'
import { fileTypeFromFile } from 'file-type'
import sharp from 'sharp'
import { rgbaToThumbHash } from 'thumbhash'

const pixels = 100_000_000
const maxFrames = 216_000
const maxSeconds = 3600
const image = (input: string | Buffer) => sharp(input, { limitInputPixels: pixels, failOn: 'error' }).timeout({ seconds: 60 })

export function assertLocalPath(path: string) {
  if (!isAbsolute(path) || /[:\0\r\n%\\]/.test(path) || path.split('/').includes('..') || path.startsWith('//')) {
    throw new Error('Expected an absolute local path')
  }
}

async function inputFile(path: string) {
  assertLocalPath(path)
  if (!(await lstat(path)).isFile()) throw new Error('Expected a regular file')
}

async function run(command: 'ffmpeg' | 'ffprobe', args: string[], timeout: number) {
  // ffprobe has no -nostdin option. Close fd 0 for both executables.
  const child = execa(command, ['-hide_banner', ...(command === 'ffmpeg' ?
    ['-nostdin', '-y', '-filter_threads', '2', '-filter_complex_threads', '2'] : []), ...args], {
    stdin: 'ignore', detached: true, killSignal: 'SIGKILL', timeout, maxBuffer: 8 * 1024 * 1024,
    extendEnv: false, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C' },
  })
  const killGroup = () => {
    if (!child.pid) return
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* group already stopped */ }
  }
  const timer = setTimeout(killGroup, timeout).unref()
  try {
    return await child
  } catch {
    killGroup()
    throw new Error('Media command failed')
  } finally {
    clearTimeout(timer)
  }
}

export async function computePHash64(imageBuffer: Buffer) {
  const bytes = await image(imageBuffer).removeAlpha().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer()
  let result = ''
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = 9 * y + x
      result += bytes[i]! > bytes[i + 1]! ? '1' : '0'
    }
  }
  return result
}

export async function extractDominantColors(imageBuffer: Buffer) {
  const rgb = await image(imageBuffer).resize(80, 80, { fit: 'fill' }).removeAlpha().toColourspace('srgb').raw().toBuffer()
  const buckets = new Map<number, number>()
  for (let i = 0; i < rgb.length; i += 3) {
    const color = ((rgb[i]! >> 4) << 8) | ((rgb[i + 1]! >> 4) << 4) | (rgb[i + 2]! >> 4)
    buckets.set(color, (buckets.get(color) ?? 0) + 1)
  }
  const colors = [...buckets].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([c]) => '#' + c.toString(16).padStart(3, '0').replace(/./g, '$&$&'))
  while (colors.length < 5) colors.push(colors[0]!)
  return colors
}

export async function computeThumbHashBase64(imageBuffer: Buffer) {
  const { data, info } = await image(imageBuffer).resize(100, 100, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return Buffer.from(rgbaToThumbHash(info.width, info.height, data)).toString('base64')
}

async function previews(input: string, workDir: string) {
  const poster = await image(input).autoOrient().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85 }).toBuffer()
  const files = { poster: join(workDir, 'poster.webp'), thumb_480: join(workDir, 'thumb_480.webp'),
    thumb_640: join(workDir, 'thumb_640.webp') }
  await writeFile(files.poster, poster)
  for (const width of [480, 640] as const) {
    await image(poster).resize({ width, withoutEnlargement: true }).webp().toFile(files[`thumb_${width}`])
  }
  return { files, thumbHash: await computeThumbHashBase64(poster), dominantColors: await extractDominantColors(poster),
    phash: await computePHash64(poster) }
}

export async function processImageFile(localPath: string, workDir: string) {
  await inputFile(localPath)
  assertLocalPath(workDir)
  const type = await fileTypeFromFile(localPath)
  if (!type?.mime.startsWith('image/') || !mediaExtensions.has(type.mime)) throw new Error('Invalid image')
  const { autoOrient, pages } = await image(localPath).metadata()
  if (autoOrient.width * autoOrient.height > pixels || (pages ?? 1) > 1000) throw new Error('Image exceeds limits')
  return { ...await previews(localPath, workDir), ...autoOrient, durationMs: null }
}

interface Probe {
  streams?: Array<{ width: number; height: number; duration?: string; nb_frames?: string; avg_frame_rate?: string
    tags?: { rotate?: string }; side_data_list?: { rotation?: number }[] }>
  format?: { duration?: string }
}

async function probe(localPath: string) {
  await inputFile(localPath)
  const type = await fileTypeFromFile(localPath)
  if (!type?.mime.startsWith('video/') || !mediaExtensions.has(type.mime)) throw new Error('Invalid video')
  // Restrict demuxers too. A playlist must not cause implicit reads of other local files.
  const input = ['-protocol_whitelist', 'file', '-threads', '2', '-max_pixels', String(8192 ** 2),
    '-f', type.mime === 'video/webm' ? 'matroska' : 'mov']
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=width,height,duration,nb_frames,avg_frame_rate:stream_tags=rotate:stream_side_data=rotation:format=duration',
    '-of', 'json', ...input, '-i', localPath], 20_000)
  const result: Probe = JSON.parse(stdout)
  const video = result.streams?.[0]
  if (!video) throw new Error('Missing video stream')
  const seconds = Number(video.duration ?? result.format?.duration)
  const [num, den] = (video.avg_frame_rate ?? '0/1').split('/').map(Number)
  const frames = Number(video.nb_frames ?? (den ? Math.round(seconds * num! / den) : 0))
  if (!(seconds > 0 && seconds <= maxSeconds && video.width > 0 && video.height > 0 &&
    video.width <= 8192 && video.height <= 8192 && frames >= 0 && frames <= maxFrames) ||
    Number(result.format?.duration) > maxSeconds) throw new Error('Video exceeds limits')
  const rotation = video.side_data_list?.find(item => item.rotation != null)?.rotation ?? Number(video.tags?.rotate ?? 0)
  const swapped = Math.abs(rotation % 180) === 90
  return { input, seconds, width: swapped ? video.height : video.width, height: swapped ? video.width : video.height }
}

export async function processVideoBasicFile(localPath: string, workDir: string) {
  assertLocalPath(workDir)
  const { width, height, seconds, input } = await probe(localPath)
  const cover = join(workDir, 'frame.png')
  const grid = join(workDir, 'grid.png')
  const filmstrip = join(workDir, 'filmstrip.webp')
  // PNG intermediates also work with minimal ffmpeg distributions without libwebp.
  // Sample across the clip and downscale before buffering up to 30 frames.
  // Prefer a representative non-black frame, falling back to the first for all-dark clips.
  const graph = `[0:v:0]trim=end_frame=${maxFrames},setpts=PTS-STARTPTS,split=2[p][s];` +
    `[p]select='isnan(prev_selected_t)+gte(t-prev_selected_t,${seconds}/30)',trim=end_frame=30,` +
    'scale=1600:1600:force_original_aspect_ratio=decrease,split=2[samples][fallback];' +
    '[samples]blackframe=amount=0,metadata=mode=select:key=lavfi.blackframe.pblack:value=98:function=less,' +
    'thumbnail=n=30,setpts=PTS-STARTPTS[best];[fallback]trim=end_frame=1[first];' +
    '[best][first]concat=n=2:v=1:a=0,trim=end_frame=1[poster];' +
    `[s]scale=192:108:force_original_aspect_ratio=decrease,pad=192:108:(ow-iw)/2:(oh-ih)/2,` +
    `fps=20/${seconds}:round=up,tpad=stop_mode=clone:stop=20,tile=5x4:nb_frames=20[strip]`
  await run('ffmpeg', ['-v', 'error', '-xerror', ...input, '-t', String(maxSeconds), '-i', localPath,
    '-filter_complex', graph, '-map', '[poster]', '-frames:v', '1', '-threads', '2', cover,
    '-map', '[strip]', '-frames:v', '1', '-threads', '2', grid], 300_000)
  await image(grid).webp().toFile(filmstrip)
  const basic = await previews(cover, workDir)
  return { ...basic, files: { ...basic.files, filmstrip }, width, height, durationMs: Math.round(seconds * 1000) }
}

export interface ShotSample { timeMs: number; score: number }

export function detectAdaptiveShots(samples: readonly ShotSample[]): number[] {
  const peaks: ShotSample[] = []
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!
    if (s.score < 10 || s.timeMs <= 0 || !Number.isFinite(s.score + s.timeMs)) continue
    const window = samples.slice(Math.max(i - 6, 0), i + 7)
      .filter(other => other !== s && Math.abs(other.timeMs - s.timeMs) <= 1500)
    const average = window.reduce((n, v) => n + v.score, 0) / (window.length + 1)
    if (s.score < Math.max(10, average * 1.4)) continue
    const prev = peaks.at(-1)
    if (!prev || s.timeMs - prev.timeMs >= 400) peaks.push(s)
    else if (s.score > prev.score) peaks[peaks.length - 1] = s
  }
  return peaks.map(p => p.timeMs)
}

export async function detectShotBoundaries(localPath: string) {
  const { input } = await probe(localPath)
  const { stderr } = await run('ffmpeg', ['-nostats', ...input, '-t', String(maxSeconds), '-i', localPath,
    '-map', '0:v:0', '-vf', 'scdet=threshold=10', '-an', '-frames:v', String(maxFrames),
    '-threads', '2', '-f', 'null', '-'], 300_000)
  const samples = [...stderr.matchAll(/lavfi\.scd\.score:\s*([\d.]+).*?lavfi\.scd\.time:\s*([\d.]+)/g)]
    .map(m => ({ timeMs: Math.round(Number(m[2]) * 1000), score: Number(m[1]) }))
  return detectAdaptiveShots(samples)
}

export async function generateClipPreview(localPath: string, outPath: string, startSec: number, durationSec: number) {
  assertLocalPath(outPath)
  if (!outPath.endsWith('.mp4') || localPath === outPath || !(startSec >= 0 && durationSec >= 2 && durationSec <= 5)) {
    throw new Error('Invalid clip options')
  }
  const { input, seconds } = await probe(localPath)
  if (startSec >= seconds) throw new Error('Clip starts past end')
  await run('ffmpeg', ['-v', 'error', '-xerror', ...input, '-ss', String(startSec), '-i', localPath,
    '-t', String(durationSec), '-map', '0:v:0', '-an', '-vf',
    'scale=960:960:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=24,tpad=stop_mode=clone:stop_duration=5',
    '-c:v', 'libx264', '-g', '24', '-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-threads', '2', outPath], 90_000)
  return outPath
}
