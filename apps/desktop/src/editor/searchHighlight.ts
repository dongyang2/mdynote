import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { FindMatch } from './find'

interface SearchHighlightState {
  matches: FindMatch[]
  current: number
}

const searchHighlightKey = new PluginKey<SearchHighlightState>('mdynoteSearchHighlight')

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mdynoteSearchHighlight: {
      setSearchHighlights: (matches: FindMatch[], current: number) => ReturnType
      clearSearchHighlights: () => ReturnType
    }
  }
}

export const SearchHighlight = Extension.create({
  name: 'mdynoteSearchHighlight',

  addCommands() {
    return {
      setSearchHighlights:
        (matches, current) =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            tr.setMeta(searchHighlightKey, { matches, current })
          }
          return true
        },
      clearSearchHighlights:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            tr.setMeta(searchHighlightKey, { matches: [], current: -1 })
          }
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<SearchHighlightState>({
        key: searchHighlightKey,
        state: {
          init: () => ({ matches: [], current: -1 }),
          apply(transaction, previous) {
            const meta = transaction.getMeta(searchHighlightKey) as
              | SearchHighlightState
              | undefined
            if (meta) return meta
            if (transaction.docChanged) {
              return { matches: [], current: -1 }
            }
            return previous
          },
        },
        props: {
          decorations(state) {
            const value = searchHighlightKey.getState(state)
            if (!value || value.matches.length === 0) return null
            return DecorationSet.create(
              state.doc,
              value.matches.map((match, index) => {
                const className =
                  index === value.current ? 'search-hit search-hit-current' : 'search-hit'
                if (match.kind === 'math') {
                  return Decoration.node(match.from, match.to, { class: className })
                }
                return Decoration.inline(match.from, match.to, { class: className })
              }),
            )
          },
        },
      }),
    ]
  },
})
