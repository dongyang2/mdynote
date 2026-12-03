import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeSettings,
  saveSettings,
} from './settings'

describe('settings', () => {
  beforeEach(() => localStorage.clear())

  it('clamps spacing values to 0..80', () => {
    const result = normalizeSettings({ headingGapTop: -5, headingGapBottom: 999 })
    expect(result.headingGapTop).toBe(0)
    expect(result.headingGapBottom).toBe(80)
  })

  it('round-trips through localStorage', () => {
    saveSettings({ ...DEFAULT_SETTINGS, headingGapTop: 32, headingGapBottom: 12 })
    const loaded = loadSettings()
    expect(loaded.headingGapTop).toBe(32)
    expect(loaded.headingGapBottom).toBe(12)
    expect(loaded.defaultTextColor).toBe(DEFAULT_SETTINGS.defaultTextColor)
  })

  it('falls back to defaults on bad data', () => {
    localStorage.setItem('mdynote.settings.v1', 'not-json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('normalizes showAppHeader and shortcuts', () => {
    const result = normalizeSettings({
      showAppHeader: false,
      shortcuts: { save: 'Ctrl+Alt+S' } as never,
    })
    expect(result.showAppHeader).toBe(false)
    expect(result.shortcuts.save).toBe('Ctrl+Alt+S')
    expect(result.shortcuts.newNote).toBe(DEFAULT_SETTINGS.shortcuts.newNote)
  })

  it('normalizes the outline highlight color', () => {
    expect(normalizeSettings({ outlineActiveColor: '#FF0000' }).outlineActiveColor).toBe(
      '#ff0000',
    )
    expect(normalizeSettings({ outlineActiveColor: 'not-a-color' }).outlineActiveColor).toBe(
      DEFAULT_SETTINGS.outlineActiveColor,
    )
  })

  it('clamps tab max chars to 2..40 with a 9-char default', () => {
    expect(DEFAULT_SETTINGS.tabMaxChars).toBe(9)
    expect(normalizeSettings({}).tabMaxChars).toBe(9)
    expect(normalizeSettings({ tabMaxChars: 1 }).tabMaxChars).toBe(2)
    expect(normalizeSettings({ tabMaxChars: 999 }).tabMaxChars).toBe(40)
    expect(normalizeSettings({ tabMaxChars: 12.4 }).tabMaxChars).toBe(12)
    expect(
      normalizeSettings({ tabMaxChars: '14' as unknown as number }).tabMaxChars,
    ).toBe(14)
  })

  it('clamps window opacity to 0.4..1 with a 100% default', () => {
    expect(DEFAULT_SETTINGS.windowOpacity).toBe(1)
    expect(normalizeSettings({}).windowOpacity).toBe(1)
    expect(normalizeSettings({ windowOpacity: 0.1 }).windowOpacity).toBe(0.4)
    expect(normalizeSettings({ windowOpacity: 9 }).windowOpacity).toBe(1)
    expect(normalizeSettings({ windowOpacity: 0.856 }).windowOpacity).toBe(0.86)
  })

  it('keeps palette slot order stable and pads missing slots', () => {
    const result = normalizeSettings({
      textPalette: ['#ffffff', '#000000'],
      defaultTextColor: '#123456',
    })
    expect(result.textPalette).toHaveLength(12)
    expect(result.textPalette.slice(0, 2)).toEqual(['#ffffff', '#000000'])
  })
})

describe('file tree visibility settings', () => {
  it('defaults to showing every file', () => {
    const settings = normalizeSettings({})
    expect(settings.showNonMarkdownFiles).toBe(true)
    expect(settings.showTxtFiles).toBe(true)
  })

  it('keeps explicit false values', () => {
    const settings = normalizeSettings({
      showNonMarkdownFiles: false,
      showTxtFiles: false,
    })
    expect(settings.showNonMarkdownFiles).toBe(false)
    expect(settings.showTxtFiles).toBe(false)
  })

  it('defaults folder IDs on and keeps an explicit off value', () => {
    expect(normalizeSettings({}).folderIdsEnabled).toBe(true)
    expect(normalizeSettings({ folderIdsEnabled: false }).folderIdsEnabled).toBe(false)
  })
})
