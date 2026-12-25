import { z } from 'zod';
import { runEvaluationSuite } from '../../lib/eval/runner.js';
import { allowMethods, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../lib/http.js';
import { requireRole } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';

const runSchema = z.object({
  limit: z.number().int().min(10).max(300).optional().default(300),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    const auth = requireRole(req, 'AGENT_OPERATOR');
    const body = runSchema.parse(await readJsonBody(req));
    const store = getStore();
    const { run, failedSamples } = await runEvaluationSuite(store, body.limit);
    await store.addAuditLog({
      actorUserId: auth.userId,
      actorLabel: auth.label,
      actorRole: auth.role,
      action: 'EVALUATION_RUN_EXECUTED',
      resourceType: 'EVALUATION',
      resourceId: run.id,
      metadataSafe: { totalCases: run.totalCases, passedCases: run.passedCases, failedCases: run.failedCases },
      ipHash: null,
    });
    sendJson(res, 200, { run, failedSamples });
  } catch (err) {
    handleApiError(res, err, '/api/evaluation/run');
  }
}
