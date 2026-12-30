// Local development & testing IMAGE/VIDEO fixtures (NOT part of the official public seed pack).
// Seeded only on demand with origin='TEAM' via `pnpm --filter @glim/db db:seed:local`.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { endianness } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { MediaVariant } from '@glim/contracts'
import { retiredTechniqueFor, seedId, techniqueFor } from '../public/catalog.js'

const width = 768, height = 432, fps = 20, frames = 40
const ink = 0x11152c, dusk = 0x353969, iris = 0x817bee, mint = 0x6aebce
const coral = 0xff806b, gold = 0xffc568, cream = 0xffeed8

function mix(a: number, b: number, t: number) {
  const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t)
  return (channel(16) << 16) | (channel(8) << 8) | channel(0)
}

// Opaque ARGB words. Horizontal spans make gradients and polygon fills cheap
// even when every frame has a different perspective.
class Scene {
  pixels = new Uint32Array(width * height)
  rect(x: number, y: number, w: number, h: number, color: number) {
    const l = Math.max(0, Math.round(x)), r = Math.min(width, Math.round(x + w))
    if (l >= r) return
    const end = Math.min(height, Math.round(y + h))
    for (let row = Math.max(0, Math.round(y)); row < end; row++) {
      this.pixels.fill(color | 0xff000000, row * width + l, row * width + r)
    }
  }
  sky(top: number, bottom: number) {
    for (let y = 0; y < height; y++) this.rect(0, y, width, 1, mix(top, bottom, y / height))
  }
  oval(x: number, y: number, rx: number, ry: number, color: number) {
    for (let row = Math.max(0, Math.ceil(y - ry)); row < Math.min(height, y + ry); row++) {
      const dx = rx * Math.sqrt(Math.max(0, 1 - ((row - y) / ry) ** 2))
      this.rect(x - dx, row, dx * 2, 1, color)
    }
  }
  disk(x: number, y: number, r: number, color: number) { this.oval(x, y, r, r, color) }
  triangle(x: number, y: number, l: number, r: number, base: number, color: number) {
    for (let row = Math.max(0, Math.ceil(Math.min(y, base))); row < Math.min(height, Math.max(y, base)); row++) {
      const t = (row - y) / (base - y)
      this.rect(x + (l - x) * t, row, (r - l) * t, 1, color)
    }
  }
}

// Block averages cover the whole poster, including the corners of wide shots.
function averageHash(pixels: Uint32Array) {
  const cells = new Float64Array(64)
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y * 8 / height) * 8
    for (let x = 0; x < width; x++) {
      const v = pixels[y * width + x]!
      const cell = row + Math.floor(x * 8 / width)
      cells[cell] = cells[cell]! + 299 * ((v >> 16) & 255) + 587 * ((v >> 8) & 255) + 114 * (v & 255)
    }
  }
  const mean = cells.reduce((a, b) => a + b) / cells.length
  return Array.from(cells, v => v > mean ? '1' : '0').join('')
}

function portrait(s: Scene, mode: 'triangle' | 'split' | 'silhouette') {
  const dark = 0x1d1931, shadow = 0x623249
  const silhouette = mode === 'silhouette'
  s.sky(silhouette ? 0x635193 : ink, silhouette ? gold : 0x55304c)
  if (silhouette) {
    s.disk(431, 210, 184, 0xffb468)
    s.disk(431, 210, 155, cream)
  }
  s.oval(384, 458, 213, 116, dark)
  s.rect(333, 262, 102, 109, dark)
  s.oval(384, 178, 105, 141, dark)
  s.oval(283, 201, 16, 28, dark)
  s.oval(485, 201, 16, 28, dark)
  if (silhouette) return
  for (let y = 88; y < 310; y++) {
    const half = 94 * Math.sqrt(1 - ((y - 188) / 122) ** 2)
    s.rect(384 - half, y, half, 1, mix(gold, coral, y / 320))
  }
  s.triangle(384, 158, 359, 384, 221, 0xbd5b50)
  s.oval(341, 167, 19, 6, dark)
  s.rect(350, 249, 34, 5, shadow)
  if (mode === 'triangle') {
    s.triangle(415, 230, 395, 451, 186, gold)
    s.oval(423, 166, 17, 5, shadow)
    s.disk(419, 166, 3, cream)
  }
}

function coast(s: Scene, muted: boolean, offset = 0) {
  const sea = muted ? 0x647b7a : dusk, sky = muted ? 0xa6b4aa : iris
  s.sky(sky, muted ? 0xe9d2b6 : 0xffba91)
  s.disk(198 - offset, 123, 62, muted ? 0xf1d8af : cream)
  for (let i = -2; i < 9; i++) {
    const x = i * 161 - offset
    s.triangle(x, 197 + 42 * Math.cos(i * 2), x - 192, x + 178, 300, mix(sky, sea, .35))
  }
  s.rect(0, 288, width, 144, sea)
  for (let i = 0; i < 38; i++) {
    s.rect((i * 233 + 1200 - offset) % 940 - 92, 296 + i * 3.6, 16 + i % 7 * 11, 2, mix(sea, cream, .21))
  }
  const x = 512 - offset
  s.triangle(x, 204, x - 48, x, 282, muted ? 0xc38b76 : 0xe74143)
  s.triangle(x + 5, 236, x + 5, x + 36, 282, cream)
  s.triangle(x, 304, x - 62, x + 56, 288, ink)
}

function city(s: Scene, blue: boolean) {
  const sky = blue ? 0x263286 : 0x075563, glow = blue ? 0x949fe8 : 0x39c4ae
  s.sky(sky, glow)
  s.disk(566, 104, 46, blue ? cream : 0xff9852)
  for (let i = 0; i < 40; i++) s.disk(i * 139 % width, i * 47 % 145, 1.3, cream)
  for (let j = 0; j < 3; j++) for (let i = 0; i < 13; i++) {
    const x = i * 72 - j * 32, y = 84 + j * 89 + (i * 67 + j * 43) % 134
    s.rect(x, y, 69, height, mix(sky, 0x08162c, .25 + j * .36))
    for (let k = 0; k < 22; k++) {
      if ((i * 23 + k * 5 + j) % 7 < 3) s.rect(x + 9 + k % 3 * 19, y + 16 + Math.floor(k / 3) * 22,
        8, 11, blue ? gold : 0xff8c46)
    }
  }
}

function corridor(s: Scene, center: number) {
  s.sky(ink, dusk)
  for (let i = 0; i < 9; i++) {
    const w = 510 * .74 ** i
    s.rect(center - w, 216 - .62 * w, 2 * w, 1.24 * w, mix(dusk, iris, i / 11))
    s.rect(center - w + 5, 222 - .62 * w, 2 * w - 10, 1.24 * w - 12, ink)
    s.rect(center - w * .65, 223 - .62 * w, w * 1.3, 3, mint)
  }
  for (const x of [-80, 104, 650, 840]) s.triangle(center, 216, x, x + 9, 432, iris)
  s.disk(center, 216, 17, gold)
}

function pottery(s: Scene, bright: boolean) {
  const bg = bright ? 0xfbf5ef : 0x070a15
  s.sky(bg, bright ? 0xe9e4e1 : ink)
  s.oval(422, 326, 179, 23, bright ? 0xd4cdd2 : 0x060813)
  s.disk(484, 219, 61, bright ? cream : dusk)
  s.disk(484, 219, 43, bg)
  s.oval(362, 299, 117, 32, bright ? 0xf4edef : ink)
  for (let x = 0; x < 234; x++) {
    s.rect(245 + x, 147, 1, 153, mix(bright ? 0xffffff : dusk, bright ? 0xe0dbe0 : 0x0a0c15, x / 234))
  }
  s.oval(362, 147, 117, 31, bright ? 0xffffff : gold)
  s.oval(362, 147, 109, 25, bright ? 0xe8e1de : ink)
  for (let y = 0; y < 83; y++) s.rect(361 + 10 * Math.sin(y * .09), 114 - y, 4, 1, mix(0xd6c2b5, bg, y / 83))
}

function neon(s: Scene) {
  s.sky(0x291351, 0xeb478b)
  s.disk(384, 189, 116, 0xff8a63)
  for (let y = 162; y < 273; y += 16) s.rect(255, y, 258, (y - 126) / 13, 0x802866)
  s.rect(0, 268, width, height, ink)
  for (let i = -9; i <= 9; i++) s.triangle(384, 268, 384 + i * 87, 388 + i * 87, 432, iris)
  for (const y of [270, 275, 284, 299, 322, 361, 425]) s.rect(0, y, width, 2, mint)
}

// The same world and camera subject make perspective vs. magnification directly comparable.
function plaza(s: Scene, move: 'push' | 'zoom' | 'orbit', t: number) {
  const angle = move === 'orbit' ? (t - .5) * 1.75 : 0
  const distance = move === 'push' ? 10 - 3.8 * t : 10
  const lens = move === 'zoom' ? 5200 / (10 - 3.8 * t) : 520
  s.sky(0x4c5193, 0xfab99b)
  s.disk(548 - angle * 220, 84, 46, cream)
  s.rect(0, 216, width, 216, 0x33345a)
  const objects = [
    [0, 0, .86, 3.3, coral], [-2.4, -4, .46, 4, mint], [2.4, -4, .46, 4, mint],
    [-5, 3, 1, 4.6, iris], [5, 3, 1, 4.6, iris], [-1.6, 6, .6, 6, gold], [1.6, 6, .6, 6, gold],
  ] as const
  const pillars = objects.map(([x, z, r, h, col]) => {
    const depth = distance + z * Math.cos(angle) + x * Math.sin(angle)
    return { x: 384 + lens * (x * Math.cos(angle) - z * Math.sin(angle)) / depth, k: lens / depth, r, h, col }
  })
  for (const { x, k, r, h, col } of pillars.sort((a, b) => a.k - b.k)) {
    const base = 216 + 1.5 * k
    s.oval(x + k * .35, base, k * (r + .5), k * .22, ink)
    s.oval(x, base, r * k, k * .12, col)
    s.rect(x - r * k, base - h * k, 2 * r * k, h * k, col)
    s.rect(x + r * k * .35, base - h * k, .65 * r * k, h * k, mix(col, ink, .28))
    s.oval(x, base - h * k, r * k, k * .12, mix(col, cream, .45))
  }
}

function scene(id: number, technique: number, title: string, colors: number[], draw: (s: Scene, t: number) => void, retired = false) {
  const code = `T-${technique}`
  const item = retired ? retiredTechniqueFor(code) : techniqueFor(code)
  const video = item.domainSlug === 'camera_movement' || item.domainSlug === 'editing'
  return {
    id: seedId(`A-${id}`), code: `A-${id}`,
    techniqueCodes: retired ? [] as string[] : [item.code],
    ...(retired ? { retiredTechniqueCode: item.code } : {}),
    primaryDemo: false,
    title, whySaved: item.summaryZh,
    mediaType: video ? 'VIDEO' as const : 'IMAGE' as const, draw,
    useTags: [item.domainSlug], styleTags: ['geometric', ...item.rhythmTags],
    dominantColors: colors.map(c => '#' + c.toString(16).padStart(6, '0')),
    licenseType: 'INTERNAL_ORIGINAL' as const, licenseInfo: 'Glim Local Test Fixture · Apache-2.0', sourceUrl: null,
  }
}

export const LOCAL_TEST_MEDIA_DEMOS = [
  scene(1025, 13, '暗颊三角 · Portrait', [ink, coral, gold], s => portrait(s, 'triangle')),
  scene(1026, 14, '日轮剪影 · Halo', [ink, cream, coral], s => portrait(s, 'silhouette')),
  scene(1027, 15, '薄荷棱光 · Prism', [ink, dusk, mint], s => {
    s.sky(ink, 0x252951)
    s.triangle(382, 46, 171, 605, 352, mint)
    s.triangle(382, 54, 182, 594, 352, 0x17192c)
    s.triangle(382, 54, 182, 363, 352, dusk)
    s.oval(395, 369, 220, 7, ink)
  }),
  scene(1028, 17, '一半明暗 · Split', [ink, coral, gold], s => portrait(s, 'split')),
  scene(1029, 20, '入夜之前 · Twilight', [0x263286, ink, gold], s => city(s, true)),
  scene(1030, 23, '三分海岸 · Red sail', [iris, dusk, coral], s => coast(s, false), true),
  scene(1031, 24, '镜面长廊 · Axis', [ink, iris, mint], s => corridor(s, 384), true),
  scene(1032, 25, '引向远灯 · Rails', [ink, iris, gold], s => corridor(s, 535), true),
  scene(1033, 33, '青夜橙窗 · After hours', [0x075563, 0xff8c46, ink], s => city(s, false)),
  scene(1034, 34, '褪色帆影 · Postcard', [0xa6b4aa, 0xc38b76, 0x647b7a], s => coast(s, true), true),
  scene(1035, 35, '白瓷晨光 · Porcelain', [0xfbf5ef, 0xd4cdd2, cream], s => pottery(s, true)),
  scene(1036, 36, '夜半茶烟 · Steam', [ink, dusk, gold], s => pottery(s, false)),
  scene(1037, 41, '霓虹落日 · Grid', [0x291351, coral, mint], neon),
  scene(1038, 1, '穿过双柱 · Push', [coral, mint, dusk], (s, t) => plaza(s, 'push', t)),
  scene(1039, 2, '原地拉近 · Zoom', [coral, mint, dusk], (s, t) => plaza(s, 'zoom', t)),
  scene(1040, 3, '绕柱半弧 · Orbit', [coral, mint, dusk], (s, t) => plaza(s, 'orbit', t)),
  scene(1041, 4, '横摇海面 · Pan', [iris, cream, dusk], (s, t) => coast(s, false, (t - .5) * 310)),
  scene(1042, 58, '四拍切换 · On beat', [iris, gold, coral], (s, t) => {
    const beat = Math.floor(t * 4)
    s.sky([iris, ink, coral, dusk][beat]!, dusk)
    for (let i = 0; i <= beat; i++) s.disk(384 + (i - beat / 2) * 165, 216, 73 - (t * 4 % 1) * 12, gold)
  }, true),
  scene(1043, 59, '日轮与唱片 · Match', [ink, coral, gold], (s, t) => {
    s.sky(t < .5 ? iris : gold, coral)
    if (t < .5) {
      s.disk(384, 216, 117, gold)
      s.rect(0, 333, width, 99, dusk)
    } else {
      s.disk(384, 216, 117, ink)
      for (let r = 104; r > 48; r -= 9) { s.disk(384, 216, r, dusk); s.disk(384, 216, r - 2, ink) }
      s.disk(384, 216, 41, gold); s.disk(384, 216, 6, ink)
      s.disk(384 + 25 * Math.cos(12 * t), 216 + 25 * Math.sin(12 * t), 5, coral)
    }
  }),
  scene(1044, 60, '跳过空隙 · Jump', [ink, mint, iris], (s, t) => {
    s.sky(ink, iris)
    s.rect(0, 317, width, 115, ink)
    const x = 128 + Math.floor(t * 4) * 168
    s.oval(x, 258, 54, 60, mint); s.rect(x - 25, 158, 50, 66, mint)
    s.oval(x, 158, 25, 6, dusk)
  }),
  scene(1045, 63, '顶点停留 · Ramp', [dusk, mint, coral], (s, t) => {
    const q = .5 + 4 * (t - .5) ** 3
    s.sky(ink, dusk)
    for (let i = 0; i < 25; i++) s.disk(82 + 25 * i, 325 - 220 * Math.sin(i * Math.PI / 24), 3, mint)
    s.disk(82 + 600 * q, 325 - 220 * Math.sin(q * Math.PI), 40, coral)
  }),
]

type Demo = typeof LOCAL_TEST_MEDIA_DEMOS[number]
type Variant = Exclude<MediaVariant, 'original' | 'vlm_grid'>
type Stored = { storageKey: string; sizeBytes: number; sha256: string }
type Manifest = Partial<Record<Variant, Stored>>

// No user media or URLs. Only a bounded raw frame stream and a locally
// synthesized mono rhythm track can reach the encoder.
async function encode(cwd: string, args: string[], input?: Readable) {
  const child = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], {
    env: { PATH: process.env.PATH }, cwd, timeout: 15_000, killSignal: 'SIGKILL',
  })
  let errors = '', output = ''
  child.stderr.on('data', data => { errors = (errors + data).slice(-1500) })
  child.stdout.on('data', data => { output += data })
  const closed = new Promise<void>((resolve, reject) => {
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`FFmpeg failed (${code}) ${errors}`)))
  })
  const writing = input ? pipeline(input, child.stdin) : Promise.resolve(child.stdin.end())
  const [status, stream] = await Promise.allSettled([closed, writing])
  if (status.status === 'rejected') throw status.reason
  if (stream.status === 'rejected') throw stream.reason
  return output
}

// Some FFmpeg builds ship libvpx without libwebp. A lossy WebP is a single
// VP8 keyframe in a padded RIFF chunk. Remove IVF's file and frame headers.
function webpFromIvf(file: Buffer) {
  if (file.toString('ascii', 0, 4) !== 'DKIF' || file.toString('ascii', 8, 12) !== 'VP80' ||
    file.readUInt32LE(32) !== file.length - 44 || (file[44]! & 1) !== 0) throw new Error('Expected one VP8 keyframe')
  const length = file.length - 44
  const webp = Buffer.alloc(20 + length + length % 2)
  webp.write('RIFF')
  webp.writeUInt32LE(webp.length - 8, 4)
  webp.write('WEBPVP8 ', 8)
  webp.writeUInt32LE(length, 16)
  file.copy(webp, 20, 44)
  return webp
}

function beatTrack() {
  const rate = 24000
  const pcm = Buffer.alloc(frames / fps * rate * 2)
  for (let i = 0; i < pcm.length / 2; i++) {
    const t = (i % (rate / 2)) / rate
    pcm.writeInt16LE(Math.round(13000 * Math.sin(2 * Math.PI * (115 - t * 140) * t) * Math.exp(-26 * t)), i * 2)
  }
  return pcm
}

function sha(data: Buffer) { return createHash('sha256').update(data).digest('hex') }

async function publish(root: string, file: string, storageKey: string, data: Buffer): Promise<Stored> {
  const path = join(root, storageKey)
  const sha256 = sha(data)
  await mkdir(dirname(path), { recursive: true })
  // Publish only complete files. Never replace an existing immutable version.
  try {
    await link(file, path)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    if (sha(await readFile(path)) !== sha256) throw new Error(`Different content already exists for ${storageKey}`)
  }
  return { storageKey, sha256, sizeBytes: data.length }
}

async function render(root: string, demo: Demo, nativeWebp: boolean) {
  const { draw, ...asset } = demo
  const video = asset.mediaType === 'VIDEO'
  const count = video ? frames : 1
  const poster = Math.floor(count / 2)
  const ext = video ? 'mp4' : 'png'
  const dir = await mkdtemp(join(root, '.glim-local-fixture-'))
  let phash = ''
  function* raw() {
    for (let i = 0; i < count; i++) {
      const s = new Scene()
      draw(s, i / count)
      if (i === poster) phash = averageHash(s.pixels)
      yield Buffer.from(s.pixels.buffer)
    }
  }
  const args = [
    '-filter_threads', '2', '-threads', '2', '-protocol_whitelist', 'pipe',
    '-f', 'rawvideo', '-pixel_format', endianness() === 'LE' ? 'bgra' : 'argb',
    '-video_size', `${width}x${height}`, '-framerate', String(fps), '-i', 'pipe:0',
  ]
  const variants: Variant[] = ['thumb_480', 'thumb_640', 'poster']
  try {
    const beat = asset.code === 'A-1042'
    if (beat) {
      await writeFile(join(dir, 'beat.pcm'), beatTrack())
      args.push('-protocol_whitelist', 'file', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', 'beat.pcm')
    }
    if (video) {
      variants.push('filmstrip', 'clip_preview')
      for (const preview of [false, true]) {
        args.push('-map', '0:v')
        if (beat) args.push('-map', '1:a', '-c:a', 'aac', '-b:a', '64k')
        if (preview) args.push('-vf', 'scale=480:270')
        args.push('-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-crf', preview ? '20' : '16',
          '-g', preview ? '5' : '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
          preview ? 'clip_preview.mp4' : 'original.mp4')
      }
    } else {
      args.push('-map', '0:v', '-c:v', 'png', '-threads', '2', '-frames:v', '1', '-update', '1', 'original.png')
    }
    for (const variant of variants) {
      if (variant === 'clip_preview') continue
      const size = variant === 'poster' ? width : variant === 'thumb_480' ? 480 : 640
      const filter = variant === 'filmstrip'
        ? 'select=not(mod(n\\,2)),scale=192:108,tile=5x4'
        : `select=eq(n\\,${poster}),scale=${size}:-2`
      args.push('-map', '0:v', '-vf', filter, '-frames:v', '1', '-pix_fmt', 'yuv420p', '-threads', '2')
      if (nativeWebp) args.push('-c:v', 'libwebp', '-quality', '88', '-f', 'webp', `${variant}.webp`)
      else args.push('-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '5', '-b:v', '4M', '-crf', '10',
        '-f', 'ivf', `${variant}.ivf`)
    }
    await encode(dir, args, Readable.from(raw(), { objectMode: false }))
    const file = join(dir, `original.${ext}`)
    const data = await readFile(file)
    const original = await publish(root, file, `assets/originals/${asset.id}/1/${sha(data)}.${ext}`, data)
    const derivativesManifest: Manifest = {}
    for (const variant of variants) {
      const name = `${variant}.${variant === 'clip_preview' ? 'mp4' : 'webp'}`
      const path = join(dir, name)
      if (!nativeWebp && variant !== 'clip_preview') {
        await writeFile(path, webpFromIvf(await readFile(join(dir, `${variant}.ivf`))))
      }
      derivativesManifest[variant] = await publish(root, path,
        `assets/derivatives/${asset.id}/1/${name}`, await readFile(path))
    }
    const metadata = {
      sha256: original.sha256, sizeBytes: original.sizeBytes, phash, width, height,
      mimeType: video ? 'video/mp4' : 'image/png', durationMs: video ? count / fps * 1000 : null,
      processState: 'READY' as const,
    }
    return {
      asset: { ...asset, ...metadata, originalStorageKey: original.storageKey,
        spaceType: 'TEAM_PUBLIC' as const, completeness: 90 },
      version: { ...metadata, id: seedId(`${asset.code}/1`), assetId: asset.id, version: 1,
        storageKey: original.storageKey, derivativesManifest },
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function generateLocalTestMediaDemos(root: string) {
  if (!root.trim()) throw new Error('Set LOCAL_STORAGE_ROOT or pass --storage-root for local test media')
  await mkdir(root, { recursive: true })
  const encoders = await encode(root, ['-encoders'])
  const nativeWebp = /\blibwebp\b/.test(encoders)
  if (!/\blibx264\b/.test(encoders) || !(nativeWebp || /\blibvpx\b/.test(encoders))) {
    throw new Error('Local test media requires FFmpeg with libx264 and either libwebp or libvpx')
  }
  const generated = []
  // At most two encoders at a time, including while unwinding a failed batch.
  for (let i = 0; i < LOCAL_TEST_MEDIA_DEMOS.length; i += 2) {
    const batch = await Promise.allSettled(LOCAL_TEST_MEDIA_DEMOS.slice(i, i + 2).map(d => render(root, d, nativeWebp)))
    for (const result of batch) {
      if (result.status === 'rejected') throw result.reason
      generated.push(result.value)
    }
  }
  return generated
}
