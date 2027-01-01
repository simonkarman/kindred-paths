import { cardNameSlug } from '@kindred-paths/shared';
import { browseCards } from '../../../browse-cards';

// Use exactly the same ID lookup and visibility checks as legacy /card/:cid.
export { default, generateMetadata } from '../page';

export async function generateStaticParams() {
  if (process.env.NEXT_PUBLIC_KP_STATIC !== 'true') return [];
  return (await browseCards()).map(card => ({ cid: card.cid, name: cardNameSlug(card.faces[0].name) }));
}
