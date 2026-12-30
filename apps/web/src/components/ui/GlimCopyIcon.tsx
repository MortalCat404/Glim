import './glim-actions.css'

const COPY_TIMERS = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>()

/** Finalized Copy Prompt Icon (Proposal A: Glim Spark Card). */
export function GlimCopyIcon() {
  return (
    <svg
      className="glim-cp-ico"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path className="cp-back" d="M4.8 14.5 V7.2 C4.8 5.76 5.96 4.6 7.4 4.6 H13.2" />
      <g className="cp-front">
        <path d="M13.6 7.6 H10.2 C8.87 7.6 7.8 8.67 7.8 10 V17.4 C7.8 18.73 8.87 19.8 10.2 19.8 H16.6 C17.93 19.8 19 18.73 19 17.4 V13.2" />
        <g className="cp-glyph">
          <path d="M10.8 12.6 H15.2" />
          <path d="M10.8 15.8 H16.0" />
        </g>
        <path className="cp-check" d="M10.6 14.2 L12.5 16.1 L16.3 12.0" />
      </g>
      <rect className="cp-spark" x="15.4" y="4.6" width="4.4" height="4.4" rx="1.25" />
    </svg>
  )
}

/** Triggers the 1350ms emerald checkmark morph on any `.glim-cp-btn`. */
export function flashCopyButton(btn: HTMLElement | null | undefined, doneLabel?: string) {
  if (!btn || !btn.classList.contains('glim-cp-btn')) return
  const existing = COPY_TIMERS.get(btn)
  if (existing !== undefined) clearTimeout(existing)
  btn.classList.add('is-copied')
  const lbl = btn.querySelector<HTMLElement>('.cp-lbl')
  const targetDone = doneLabel ?? btn.dataset.cpDone
  if (lbl && targetDone) {
    if (!btn.dataset.cpOrig) btn.dataset.cpOrig = lbl.textContent ?? ''
    lbl.textContent = targetDone
  }
  const timer = setTimeout(() => {
    btn.classList.remove('is-copied')
    if (lbl && btn.dataset.cpOrig !== undefined) {
      lbl.textContent = btn.dataset.cpOrig
      delete btn.dataset.cpOrig
    }
    COPY_TIMERS.delete(btn)
  }, 1350)
  COPY_TIMERS.set(btn, timer)
}
