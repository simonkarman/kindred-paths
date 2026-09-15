import { WorkspaceCommandSchema } from '@kindred-paths/shared';
import { getWorkspace, applyWorkspaceCommand } from '@/core/workspace/operations';
import { apiResult, readJson } from '@/lib/api-response';
export const runtime = 'nodejs';
export const GET = () => apiResult(getWorkspace);
export const POST = (request: Request) =>
  apiResult(async () => applyWorkspaceCommand(WorkspaceCommandSchema.parse(await readJson(request))));
