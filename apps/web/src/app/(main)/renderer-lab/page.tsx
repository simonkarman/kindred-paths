import { browseCards } from '../browse-cards';
import { RendererLab } from './renderer-lab';
import { DynamicOnly } from '@/components/dynamic-only';
export default async function RendererLabPage() {
  const cards = process.env.NEXT_PUBLIC_KP_STATIC === 'true' ? [] : (await browseCards()).filter(card => card.tags?.golden === true);
  return <DynamicOnly><RendererLab cards={cards} /></DynamicOnly>;
}
