import { getCollectionPath } from '../config';
import { contentVersion } from '../storage';
/** Namespace browser recovery and future workspaces without exposing local filesystem paths. */
export function getEditorContext() {
  return { collectionId: contentVersion(getCollectionPath()), aiAvailable: !!process.env.ANTHROPIC_API_KEY };
}
