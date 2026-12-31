import { DynamicOnly } from '@/components/dynamic-only';
import { EditorHost } from '@/components/editor/editor-host';
import { browseCards } from '../browse-cards';
export default async function EditorPage() {
  const cards =
    process.env.NEXT_PUBLIC_KP_STATIC === 'true'
      ? []
      : (await browseCards())
        .map((c) => ({ cid: c.cid, name: c.faces[0].name }))
        .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <DynamicOnly>
      <EditorHost cards={cards} />
    </DynamicOnly>
  );
}
