// Single-key shortcuts share one switch, because they must be possible to turn off (WCAG 2.1.4).
import { useSyncExternalStore } from 'react'

const storageKey = 'list-shortcuts'
const listeners = new Set<() => void>()

export const singleKeysEnabled = () => localStorage.getItem(storageKey) !== 'off'

export function setSingleKeys(on: boolean) {
  localStorage.setItem(storageKey, on ? 'on' : 'off')
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useSingleKeys = () => useSyncExternalStore(subscribe, singleKeysEnabled)

/** The letter of a key press. A Ukrainian layout types Cyrillic on these keys, so fall back to the physical one. */
export const letterOf = (event: { key: string; code: string }) =>
  /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : event.code.replace('Key', '').toLowerCase()

/** Where a letter is text, or picks an option. */
export const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"])') !== null

/** A form, menu or confirmation that a shortcut must not open something over. The record panel is not one. */
export const hasBlockingDialog = () =>
  document.querySelector('[role="dialog"]:not([data-record-panel]), [role="alertdialog"], [role="menu"]') !== null

export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)
