import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHORTCUTS,
  normalizeShortcuts,
  shortcutFromEvent,
} from './shortcuts'

describe('shortcuts', () => {
  it('fills missing actions with defaults', () => {
    const result = normalizeShortcuts({ save: 'Ctrl+Alt+S' })
    expect(result.save).toBe('Ctrl+Alt+S')
    expect(result.newNote).toBe(DEFAULT_SHORTCUTS.newNote)
  })

  it('ignores invalid values', () => {
    const result = normalizeShortcuts({ save: 42, newNote: '' })
    expect(result.save).toBe(DEFAULT_SHORTCUTS.save)
    expect(result.newNote).toBe(DEFAULT_SHORTCUTS.newNote)
  })

  it('formats keyboard events', () => {
    expect(
      shortcutFromEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, shiftKey: true }),
      ),
    ).toBe('Ctrl+Shift+S')
    expect(
      shortcutFromEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true })),
    ).toBe('Ctrl+,')
    expect(
      shortcutFromEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true })),
    ).toBeNull()
  })
})
