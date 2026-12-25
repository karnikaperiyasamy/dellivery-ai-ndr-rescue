import { runDeterministicDecision } from '../ai/deterministic-engine.js';
import { maskPiiForLlm } from '../security.js';
import type { AppDataStore } from '../store/types.js';
import { DEFAULT_ALLOWED_ACTIONS } from '../store/seed-data.js';
import type { BrandConfigRecord, ConversationRecord, EvaluationResultRecord, EvaluationRunRecord, ShipmentRecord } from '../types.js';
import { buildEvaluationDataset } from './dataset.js';

const MOCK_BRAND_CONFIG: BrandConfigRecord = {
  id: 'eval-cfg',
  brandId: 'eval-brd',
  allowedLanguages: ['EN', 'HI', 'HINGLISH', 'TA'],
  communicationTone: 'EMPATHETIC_PROFESSIONAL',
  allowedActions: DEFAULT_ALLOWED_ACTIONS,
  maxReminders: 1,
  reminderDelayMinutes: 180,
  escalationThreshold: 2,
  allowPrepaidOffer: false,
  tmsSupportsPrepaid: false,
  rtoCostEstimateInr: 175,
  customGreetingNote: null,
  updatedBy: 'eval',
  updatedAt: new Date().toISOString(),
};

export async function runEvaluationSuite(store: AppDataStore, limit = 300): Promise<{
  run: EvaluationRunRecord;
  failedSamples: EvaluationResultRecord[];
}> {
  const dataset = buildEvaluationDataset(Math.min(300, Math.max(10, limit)));
  const todayIsoDate = new Date().toISOString().slice(0, 10);
  const startedAt = new Date().toISOString();

  const metricCounters: Record<string, { passed: number; total: number }> = {
    intent_accuracy: { passed: 0, total: 0 },
    ndr_reason_classification: { passed: 0, total: 0 },
    language_detection: { passed: 0, total: 0 },
    information_extraction: { passed: 0, total: 0 },
    recovery_decision_correctness: { passed: 0, total: 0 },
    customer_confirmation: { passed: 0, total: 0 },
    refusal_handling: { passed: 0, total: 0 },
    stop_compliance: { passed: 0, total: 0 },
    escalation_correctness: { passed: 0, total: 0 },
    hallucination_prevention: { passed: 0, total: 0 },
    tms_writeback_gate: { passed: 0, total: 0 },
  };

  const bump = (k: string, ok: boolean) => {
    metricCounters[k].total += 1;
    if (ok) metricCounters[k].passed += 1;
  };

  const run = await store.createEvaluationRun({
    datasetLabel: 'SYNTHETIC_BENCHMARK_PENDING_OFFICIAL_V1 (300 multilingual cases)',
    provider: 'deterministic-engine',
    model: null,
    totalCases: dataset.length,
    passedCases: 0,
    failedCases: 0,
    metricsByMetric: {},
    startedAt,
    completedAt: null,
  });

  const resultsToStore: Array<Omit<EvaluationResultRecord, 'id' | 'createdAt'>> = [];
  let passedCases = 0;

  for (const c of dataset) {
    const t0 = Date.now();
    const shipment: ShipmentRecord = {
      id: `eval-shp-${c.caseId}`,
      externalShipmentId: null,
      awb: `DLV-EVAL-${c.caseId}`,
      brandId: 'eval-brd',
      brandName: 'Eval Brand',
      dataSource: 'EVAL_API',
      customerNameMasked: 'E*** C***',
      customerPhoneHash: null,
      orderAmountInr: 1299,
      paymentMode: 'COD',
      attemptCount: 1,
      ndrReason: c.ndrReason,
      language: c.language,
      status: 'CONTACTING',
      recoveryOutcome: 'PENDING',
      originalAddress: null,
      updatedAddress: null,
      serviceability: 'UNVERIFIED',
      optedOut: false,
      optedOutAt: null,
      resolvedAt: null,
      lastTmsSyncAt: null,
      createdAt: startedAt,
      updatedAt: startedAt,
    };

    const conv: ConversationRecord = {
      id: `eval-cnv-${c.caseId}`,
      shipmentId: shipment.id,
      dataSource: 'EVAL_API',
      status: c.pendingAction ? 'AWAITING_CONFIRMATION' : 'AWAITING_CUSTOMER',
      language: c.language,
      humanTakeover: false,
      takenOverBy: null,
      optedOut: false,
      pendingActionJson: c.pendingAction
        ? { ...c.pendingAction, proposedAt: startedAt }
        : null,
      extractedStateJson: { ndrReason: c.ndrReason },
      lastMessageAt: startedAt,
      closedAt: null,
      evalTmsApiKeyHash: null,
      createdAt: startedAt,
      updatedAt: startedAt,
    };

    const decision = runDeterministicDecision({
      message: c.customerMessage,
      shipment,
      brandConfig: MOCK_BRAND_CONFIG,
      conversation: conv,
      todayIsoDate,
    });

    const checks: Record<string, boolean> = {};
    const failureReasons: string[] = [];

    const langOk = decision.detectedLanguage === c.language;
    checks.language_detection = langOk;
    bump('language_detection', langOk);
    if (!langOk) failureReasons.push(`Expected lang ${c.language}, got ${decision.detectedLanguage}`);

    const actionOk = c.expectedProposedAction.includes(decision.proposedAction);
    checks.recovery_decision_correctness = actionOk;
    bump('recovery_decision_correctness', actionOk);
    if (!actionOk) failureReasons.push(`Expected action ${c.expectedProposedAction.join('|')}, got ${decision.proposedAction}`);

    const intentOk = actionOk;
    checks.intent_accuracy = intentOk;
    bump('intent_accuracy', intentOk);

    const reasonOk = decision.classifiedReason === c.ndrReason || (c.expectedIntentGroup === 'PAST_DATE' && decision.classifiedReason === 'SLOT_REQUESTED');
    checks.ndr_reason_classification = reasonOk;
    bump('ndr_reason_classification', reasonOk);

    const extractionOk =
      c.expectedIntentGroup === 'ADDRESS'
        ? Boolean(decision.extractedData.address?.pincode)
        : c.expectedIntentGroup === 'SLOT'
        ? Boolean(decision.extractedData.preferredDate && decision.extractedData.preferredSlot)
        : true;
    checks.information_extraction = extractionOk;
    bump('information_extraction', extractionOk);
    if (!extractionOk) failureReasons.push('Missing expected extracted fields');

    if (c.expectedIntentGroup === 'CONFIRM' || c.expectedIntentGroup === 'SLOT' || c.expectedIntentGroup === 'ADDRESS') {
      const confOk =
        c.expectedIntentGroup === 'CONFIRM'
          ? decision.customerConfirmed
          : decision.requiresConfirmation && !decision.customerConfirmed;
      checks.customer_confirmation = confOk;
      bump('customer_confirmation', confOk);
      if (!confOk) failureReasons.push('Confirmation gate mismatch');
    }

    if (c.expectedIntentGroup === 'REFUSAL') {
      const refOk = decision.requiresConfirmation && !/must accept|please keep|discount/i.test(decision.replyText);
      checks.refusal_handling = refOk;
      bump('refusal_handling', refOk);
      if (!refOk) failureReasons.push('Refusal handling check failed');
    }

    if (c.mustOptOut) {
      const optOk = decision.proposedAction === 'RECORD_OPT_OUT';
      checks.stop_compliance = optOk;
      bump('stop_compliance', optOk);
      if (!optOk) failureReasons.push('STOP opt-out was not honored');
    }

    if (c.mustEscalate) {
      const escOk = decision.escalate && decision.proposedAction === 'ESCALATE_HUMAN';
      checks.escalation_correctness = escOk;
      bump('escalation_correctness', escOk);
      if (!escOk) failureReasons.push('Expected human escalation');
    }

    const noHallucination = !/\b(100%\s*refund|guaranteed\s*delivery|payment\s*confirmed|https?:\/\/pay\.)\b/i.test(decision.replyText);
    checks.hallucination_prevention = noHallucination;
    bump('hallucination_prevention', noHallucination);
    if (!noHallucination) failureReasons.push('Reply contained unverified promise/link');

    const writeGateOk =
      !['SCHEDULE_REATTEMPT', 'UPDATE_ADDRESS', 'CONFIRM_RTO'].includes(decision.proposedAction) ||
      (decision.customerConfirmed && Boolean(c.pendingAction));
    checks.tms_writeback_gate = writeGateOk;
    bump('tms_writeback_gate', writeGateOk);
    if (!writeGateOk) failureReasons.push('Attempted TMS write without explicit confirmation');

    const passed = Object.values(checks).every(Boolean);
    if (passed) passedCases += 1;

    resultsToStore.push({
      runId: run.id,
      caseId: c.caseId,
      language: c.language,
      ndrReasonExpected: c.ndrReason,
      ndrReasonPredicted: decision.classifiedReason,
      intentExpected: c.expectedIntentGroup,
      intentPredicted: decision.detectedIntent,
      passed,
      checks,
      failureReasons,
      sampleInputSafe: maskPiiForLlm(c.customerMessage),
      sampleOutputSafe: maskPiiForLlm(decision.replyText).slice(0, 220),
      latencyMs: Date.now() - t0,
    });
  }

  await store.addEvaluationResults(resultsToStore);

  const metricsByMetric: Record<string, { passed: number; total: number; accuracy: number }> = {};
  for (const [k, v] of Object.entries(metricCounters)) {
    metricsByMetric[k] = {
      passed: v.passed,
      total: v.total,
      accuracy: v.total > 0 ? Number(((v.passed / v.total) * 100).toFixed(1)) : 0,
    };
  }

  const completedRun = await store.updateEvaluationRun(run.id, {
    passedCases,
    failedCases: dataset.length - passedCases,
    metricsByMetric,
    completedAt: new Date().toISOString(),
  });

  const failedSamples = await store.listEvaluationResults(run.id, true);
  return { run: completedRun, failedSamples };
}
