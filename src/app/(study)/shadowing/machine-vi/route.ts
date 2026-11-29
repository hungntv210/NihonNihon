import path from 'node:path';
import { databasePath } from '../../../../core/config.ts';
import { isSignedIn } from '../../../../server/auth.ts';
import { sameOrigin } from '../../../../server/http.ts';
import { handleMachineVi } from '../machine-vi-handler.ts';

export async function POST(request: Request) {
  return handleMachineVi(request, {
    isAuthenticated: isSignedIn,
    sameOriginCheck: sameOrigin,
    ledgerFile: path.join(path.dirname(databasePath()), 'private', 'shadowing-vi', 'quota.json'),
  });
}
