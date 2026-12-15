export function isEditing(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable ||
    !!target.closest('input, textarea, select, [role="textbox"], [role="combobox"], [role="listbox"], [role="option"], [contenteditable="true"]'))
}

export function ignoredKey(event: KeyboardEvent) {
  return event.isComposing || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey ||
    event.metaKey || event.shiftKey || isEditing(event.target) || isEditing(document.activeElement)
}

export function validLink(text: string) {
  const url = URL.parse(text)
  return !!url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
}

export function readTransfer(data: DataTransfer | null): File | string | null {
  const file = data?.files[0]
  if (file) return file
  const text = (data?.getData('text/plain') || data?.getData('text/uri-list') || '').trim()
  return validLink(text) ? text : null
}
