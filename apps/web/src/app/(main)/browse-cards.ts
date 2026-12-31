import { connection } from 'next/server';
import { filterCardsBasedOnSearch } from '@kindred-paths/shared';
import { getVisibleCards } from '@/core/collection/cards';

// Keep the home counts and the searchable collection inside the same export boundary.
export async function browseCards() {
  const snapshot = process.env.NEXT_PUBLIC_KP_STATIC === 'true';
  if (!snapshot) await connection();
  const cards = await getVisibleCards();
  const query = snapshot && process.env.KP_STATIC_EXPORT_QUERY?.trim();
  return query ? filterCardsBasedOnSearch(cards, query) : cards;
}
