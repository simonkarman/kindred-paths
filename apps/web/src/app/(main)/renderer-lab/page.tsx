import { getAllCards } from '@/core/collection/cards';
import { RendererLab } from './renderer-lab';
import { DynamicOnly } from '@/components/dynamic-only';
export default async function RendererLabPage() {
  const cards = (await getAllCards()).filter(card => card.tags?.golden === true);
  return <DynamicOnly><RendererLab cards={cards} /></DynamicOnly>;
}
