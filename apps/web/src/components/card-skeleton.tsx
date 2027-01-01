import { renderTypeLine, type SerializedCard } from '@kindred-paths/shared';

export function CardSkeleton({ card, side }: { card: SerializedCard; side: number }) {
  const face = card.faces[side] ?? card.faces[0];
  return <span aria-hidden="true" className="card-skeleton named-skeleton">
    <strong>{face.name}</strong>
    <span>{renderTypeLine(face, card.isToken)}</span>
  </span>;
}
