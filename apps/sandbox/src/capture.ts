// Captures the live sandbox stage to a PNG inside the opaque iframe without any
// external network requests or extra dependencies (CSP connect-src 'none' safe).

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob || !blob.size) throw new Error('Unable to encode snapshot PNG.')
  return new Uint8Array(await blob.arrayBuffer())
}

function collectCss(): string {
  let css = ''
  for (const el of document.querySelectorAll('style')) {
    if (el.getAttribute('type') === 'text/tailwindcss') continue
    css += (el.textContent ?? '') + '\n'
  }
  // Inside <foreignObject>, :root matches the outer <svg> rather than the XHTML
  // wrapper, so mirror :root selectors onto our wrapper attribute as well.
  return css
    .replace(/:root\[data-theme="([^"]+)"\]/g, ':root[data-theme="$1"], [data-glim-root][data-theme="$1"]')
    .replace(/:root(?![\w-])/g, ':root, [data-glim-root]')
    .replace(/\]\]>/g, ']]]]><![CDATA[>')
}

export async function captureStageSnapshot(): Promise<Uint8Array> {
  const stage = document.getElementById('stage')
  if (!stage || !stage.childElementCount || stage.querySelector('#failure')) {
    throw new Error('Preview is not ready to capture.')
  }

  const viewW = Math.max(1, Math.round(window.innerWidth || stage.clientWidth || 640))
  const viewH = Math.max(1, Math.round(window.innerHeight || stage.clientHeight || 480))
  const hasScroll = Boolean(window.scrollX || window.scrollY)
  // When un-scrolled, capture the full un-clipped component box (up to 1440px)
  // so tall components like 560px canvases or receipt printers aren't chopped off.
  const width = hasScroll ? viewW : Math.max(viewW, Math.min(1440, Math.round(stage.scrollWidth || viewW)))
  const height = hasScroll ? viewH : Math.max(viewH, Math.min(1440, Math.round(stage.scrollHeight || viewH)))
  const scale = Math.min(2, Math.max(1, 960 / Math.max(width, height)))
  const outW = Math.min(1600, Math.max(1, Math.round(width * scale)))
  const outH = Math.min(1600, Math.max(1, Math.round(height * scale)))

  const rootStyle = getComputedStyle(document.documentElement)
  const bg = rootStyle.backgroundColor || (document.documentElement.dataset.theme === 'light' ? '#faf8ff' : '#09080e')
  const fg = rootStyle.color || (document.documentElement.dataset.theme === 'light' ? '#14111b' : '#faf8ff')
  const font = rootStyle.font || '100%/1.5 system-ui, sans-serif'

  // Allow one animation tick when unpaused so initial WebGL/canvas draws commit.
  if (document.documentElement.dataset.paused !== 'true') {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  }

  // Fast path only when #stage directly contains a single bare <canvas> with no
  // styled wrapper or overlay siblings (otherwise preserve wrapper bg/UI below).
  const canvases = Array.from(stage.querySelectorAll('canvas'))
  if (canvases.length === 1 && stage.childElementCount === 1 && stage.firstElementChild === canvases[0]) {
    const out = document.createElement('canvas')
    out.width = outW
    out.height = outH
    const ctx = out.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable.')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, outW, outH)
    ctx.drawImage(canvases[0]!, 0, 0, outW, outH)
    return canvasToPngBytes(out)
  }

  // Universal DOM + SVG + Tailwind + WebGL/2D <canvas> path via SVG foreignObject.
  const clone = stage.cloneNode(true) as HTMLElement
  clone.style.minHeight = `${height}px`
  clone.style.width = `${width}px`
  if (window.scrollX || window.scrollY) {
    clone.style.transform = `translate(${-window.scrollX}px, ${-window.scrollY}px)`
  }

  const cloneCanvases = clone.querySelectorAll('canvas')
  canvases.forEach((orig, idx) => {
    const target = cloneCanvases[idx]
    if (!target) return
    try {
      const rect = orig.getBoundingClientRect()
      const img = document.createElement('img')
      img.src = orig.toDataURL('image/png')
      img.className = orig.className
      const existingStyle = orig.getAttribute('style') ?? ''
      img.setAttribute(
        'style',
        `${existingStyle}${existingStyle && !existingStyle.endsWith(';') ? ';' : ''}width:${rect.width}px;height:${rect.height}px;display:block;`,
      )
      target.replaceWith(img)
    } catch { /* ignore unreadable canvas */ }
  })

  const origFields = stage.querySelectorAll('input, textarea')
  const cloneFields = clone.querySelectorAll('input, textarea')
  origFields.forEach((orig, idx) => {
    const target = cloneFields[idx]
    if (!target) return
    if (orig instanceof HTMLTextAreaElement) {
      target.textContent = orig.value
    } else if (orig instanceof HTMLInputElement) {
      target.setAttribute('value', orig.value)
      if (orig.checked) target.setAttribute('checked', '')
    }
  })

  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
  const css = collectCss()
  const xhtml = new XMLSerializer().serializeToString(clone)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<foreignObject width="100%" height="100%">`
    + `<div xmlns="http://www.w3.org/1999/xhtml" data-glim-root="" data-theme="${theme}" style="margin:0;width:${width}px;height:${height}px;overflow:hidden;background:${bg};color:${fg};font:${font}">`
    + `<style><![CDATA[${css}]]></style>${xhtml}</div></foreignObject></svg>`

  const img = new Image()
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('Unable to rasterize stage snapshot.'))
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })

  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const ctx = out.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D context unavailable.')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, outW, outH)
  ctx.drawImage(img, 0, 0, outW, outH)
  return canvasToPngBytes(out)
}
