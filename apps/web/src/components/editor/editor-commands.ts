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
    | { type: 'flip' }
    | { type: 'balance' }
    | { type: 'versions' }
    | { type: 'summary' }
    | { type: 'enlarge' }
    | { type: 'compare' };
  disabled?: string;
};
export function colorLabel(token?: boolean) {
  return token ? 'Token colors' : 'Color indicator';
}

export function editorCommands(state: DraftSession, face: number): EditorCommand[] {
  const layout = new Layout(state.card.layout);
  const target = layout.isDualFaceLayout() ? layout.faceLabel(face) : 'Card';
  const scope = (p: EditorProperty) => ['rarity', 'layout', 'collectorNumber', 'tags', 'artFocus'].includes(p) ? 'Card' : target;
  const propertyLabel = (p: EditorProperty) => p === 'givenColors' ? colorLabel(state.card.isToken) : p;
  const properties = editorProperties.filter(p =>
    p !== 'artFocus' && !(face && layout.id === 'adventure' && ['art', 'setting'].includes(p)));
  return [
    ...(layout.isDualFaceLayout() ? [{
      id: 'flip', label: `Switch to ${layout.faceLabel(1 - face)} · ⌘I`,
      keywords: 'flip other side face', action: { type: 'flip' as const },
    }] : []),
    ...properties.map((property) => ({
      id: `focus-${property}`,
      label: `${scope(property)} · ${property === 'pt' ? 'Power / toughness' : propertyLabel(property)}`,
      keywords:
        property === 'manaCost' ? 'mana cost' : property === 'givenColors' ? 'color indicator' : undefined,
      action: { type: 'focus' as const, property, face },
    })),
    ...properties.map((property) => ({
      id: `revert-${property}`,
      label: `Revert ${propertyLabel(property)} · ${scope(property)}`,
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
    { id: 'revertAll', label: 'Reset card changes', keywords: 'revert discard baseline', action: { type: 'revertAll' } },
    { id: 'balance', label: '/balance · Compare with recent cards on Scryfall', action: { type: 'balance' } },
    { id: 'versions', label: 'Card history · previous versions', action: { type: 'versions' }, disabled: state.isNew ? 'Save first' : undefined },
    { id: 'summary', label: 'Copy card summary', keywords: 'explain explanation', action: { type: 'summary' } },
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
    { id: 'ask', label: 'Ask AI about this draft · ⌘J', keywords: 'chat kindred', action: { type: 'focus', property: 'ai', face } },
    {
      id: 'delete',
      label: state.card.tags?.deleted ? 'Restore card' : 'Delete card',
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
