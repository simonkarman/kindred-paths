import {
  Layout,
  editorProperties,
  cardLayouts,
  cardRarities,
  type DraftCommand,
  type DraftSession,
  type EditorProperty,
} from '@kindred-paths/shared';
export type EditorCommand = {
  id: string;
  label: string;
  keywords?: string;
  action:
    | DraftCommand
    | { type: 'focus'; property: EditorProperty | 'ai'; face: number }
    | { type: 'save' }
    | { type: 'new' }
    | { type: 'clone' }
    | { type: 'close' }
    | { type: 'refresh' }
    | { type: 'enlarge' }
    | { type: 'compare' };
  disabled?: string;
};
export function editorCommands(state: DraftSession, face: number): EditorCommand[] {
  const layout = new Layout(state.card.layout);
  const target = layout.isDualFaceLayout() ? layout.faceLabel(face) : 'Card';
  return [
    ...editorProperties.map((property) => ({
      id: `focus-${property}`,
      label: `${target} · ${property === 'pt' ? 'Power / toughness' : property}`,
      keywords:
        property === 'manaCost' ? 'mana cost' : property === 'givenColors' ? 'color indicator' : undefined,
      action: { type: 'focus' as const, property, face },
    })),
    ...editorProperties.map((property) => ({
      id: `revert-${property}`,
      label: `Revert ${property} · ${target}`,
      action: { type: 'revert' as const, property, face },
    })),
    ...cardLayouts.map((layout) => ({
      id: `layout-${layout}`,
      label: `Set layout to ${layout}`,
      keywords: 'card layout',
      action: { type: 'set' as const, patch: { property: 'layout' as const, value: layout } },
    })),
    ...cardRarities.map((rarity) => ({
      id: `rarity-${rarity}`,
      label: `Set rarity to ${rarity}`,
      action: { type: 'set' as const, patch: { property: 'rarity' as const, value: rarity } },
    })),
    ...state.card.faces.map((f, i) => ({
      id: `face-${i}`,
      label: `Edit ${layout.faceLabel(i).toLowerCase()} rules · ${f.name}`,
      action: { type: 'focus' as const, property: 'rules' as const, face: i },
    })),
    {
      id: 'undo',
      label: 'Undo last change',
      action: { type: 'undo' },
      disabled: !state.past.length ? 'No earlier change' : undefined,
    },
    {
      id: 'redo',
      label: 'Redo change',
      action: { type: 'redo' },
      disabled: !state.future.length ? 'Nothing to redo' : undefined,
    },
    { id: 'revertAll', label: 'Revert entire draft to saved baseline', action: { type: 'revertAll' } },
    { id: 'save', label: 'Save card', action: { type: 'save' } },
    {
      id: 'compare',
      label: 'Compare or reload saved version',
      keywords: 'external conflict disk',
      action: { type: 'compare' },
    },
    { id: 'new', label: 'New card', action: { type: 'new' } },
    { id: 'clone', label: 'Clone this card', action: { type: 'clone' } },
    { id: 'close', label: 'Close editor', action: { type: 'close' } },
    { id: 'refresh', label: 'Refresh preview', action: { type: 'refresh' } },
    { id: 'enlarge', label: 'Enlarge preview', action: { type: 'enlarge' } },
    { id: 'ask', label: 'Ask AI about this draft', action: { type: 'focus', property: 'ai', face } },
    {
      id: 'delete',
      label: state.card.tags?.deleted ? 'Restore soft-deleted card' : 'Soft-delete this card',
      action: {
        type: 'set',
        patch: {
          property: 'tags',
          value: { ...state.card.tags, deleted: state.card.tags?.deleted ? undefined : true },
        },
      },
    },
  ];
}
