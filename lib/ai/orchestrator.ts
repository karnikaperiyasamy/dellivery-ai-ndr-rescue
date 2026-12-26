import { invalidateServerCache } from '../cache.js';
import { getEnv } from '../env.js';
import { getTodayIstDate, validateRescheduleDateIst } from '../ist-date.js';
import { detectLanguage, normalizeAllowedLanguage } from '../language.js';
import { detectPromptInjection, maskPiiForLlm, safeLog, sha256Hex } from '../security.js';
import { isValidIndianPincodeFormat } from '../serviceability.js';
import type { AppDataStore } from '../store/types.js';
import { TmsService } from '../tms/service.js';
import type { TmsWriteActionType } from '../tms/types.js';
import type {
  BrandRecord,
  ConversationRecord,
  DataSource,
  ExtractedConversationState,
  LanguageCode,
  PendingActionState,
  RecoveryActionType,
  ShipmentRecord,
  StructuredAddress,
} from '../types.js';
import { runDeterministicDecision } from './deterministic-engine.js';
import { callGroqDecision } from './groq-provider.js';
import { buildInitialGreeting, buildSystemPrompt } from './prompts.js';
import type { AgentDecisionOutput } from './schemas.js';

function todayIso(): string {
  return getTodayIstDate();
}

export interface StartConversationResult {
  conversation: ConversationRecord;
  initialMessage: string;
  shipment: ShipmentRecord;
}

export interface ProcessTurnResult {
  conversation: ConversationRecord;
  shipment: ShipmentRecord;
  replyMessages: Array<{ text: string }>;
  duplicateMessage: boolean;
  actionExecuted: boolean;
  tmsStatus?: string;
}

export class NdrAgentOrchestrator {
  private tmsService: TmsService;

  constructor(private store: AppDataStore, tmsService?: TmsService) {
    this.tmsService = tmsService ?? new TmsService(store);
  }

  async startConversation(params: {
    shipment: ShipmentRecord;
    brand: BrandRecord;
    dataSource: DataSource;
    preferredLanguage?: LanguageCode;
    evalTmsApiKey?: string;
  }): Promise<StartConversationResult> {
    const { shipment, brand, dataSource, preferredLanguage, evalTmsApiKey } = params;
    const allowedLangs = brand.configuration.allowedLanguages;
    const language = normalizeAllowedLanguage(preferredLanguage ?? shipment.language ?? 'EN', allowedLangs);

    const conversation = await this.store.createConversation({
      shipmentId: shipment.id,
      dataSource,
      language,
      status: 'AWAITING_CUSTOMER',
      evalTmsApiKeyHash: evalTmsApiKey ? sha256Hex(evalTmsApiKey) : null,
    });

    const greeting = buildInitialGreeting({
      language,
      brandName: brand.name,
      awb: shipment.awb,
      orderAmountInr: shipment.orderAmountInr,
      ndrReason: shipment.ndrReason,
      isDemoSandbox: dataSource === 'DEMO_SANDBOX',
    });

    const startWrites: Array<Promise<unknown>> = [
      this.store.addMessage({
        conversationId: conversation.id,
        sender: 'AI_AGENT',
        text: greeting,
        maskedText: maskPiiForLlm(greeting),
        language,
        idempotencyKey: `ai-init:${conversation.id}`,
        metadataSafe: { step: 'INITIAL_OUTREACH', dataSource },
      }),
      this.store.updateShipment(shipment.id, {
        status: 'CONTACTING',
        language,
      }),
      this.store.addTimelineEvent({
        shipmentId: shipment.id,
        eventType: 'CONTACT_INITIATED',
        actor: 'ai_agent',
        status: 'INFO',
        summary: `AI initiated NDR outreach in ${language} (${dataSource}).`,
        metadataSafe: { conversationId: conversation.id, language, ndrReason: shipment.ndrReason },
      }),
    ];

    // Schedule at most 1 persisted DB-backed reminder job if unreachable/open
    if (brand.configuration.maxReminders >= 1 && !shipment.optedOut) {
      const scheduledFor = new Date(Date.now() + brand.configuration.reminderDelayMinutes * 60_000).toISOString();
      startWrites.push(
        this.store.createReminderJob({
          shipmentId: shipment.id,
          conversationId: conversation.id,
          attemptNumber: 1,
          scheduledFor,
        })
      );
    }

    const results = await Promise.all(startWrites);
    invalidateServerCache('dashboard:');
    const updatedShipment = (results[1] as ShipmentRecord) ?? shipment;
    return {
      conversation,
      initialMessage: greeting,
      shipment: updatedShipment,
    };
  }

  async processCustomerMessage(params: {
    conversationId: string;
    text: string;
    idempotencyKey?: string;
    evalTmsApiKey?: string;
  }): Promise<ProcessTurnResult> {
    const conv = await this.store.getConversationById(params.conversationId);
    if (!conv) {
      throw new Error(`CONVERSATION_NOT_FOUND:${params.conversationId}`);
    }
    const shipment = await this.store.getShipmentById(conv.shipmentId);
    if (!shipment) {
      throw new Error(`SHIPMENT_NOT_FOUND:${conv.shipmentId}`);
    }
    const brand = await this.store.getBrandById(shipment.brandId);
    if (!brand) {
      throw new Error(`BRAND_NOT_FOUND:${shipment.brandId}`);
    }

    const cleanText = params.text.trim();
    const detectedLang = normalizeAllowedLanguage(
      detectLanguage(cleanText, conv.language),
      brand.configuration.allowedLanguages
    );

    // 1. Idempotency guard for duplicate incoming customer messages
    const msgKey = params.idempotencyKey ?? null;
    const savedCustomer = await this.store.addMessage({
      conversationId: conv.id,
      sender: 'CUSTOMER',
      text: cleanText,
      maskedText: maskPiiForLlm(cleanText),
      language: detectedLang,
      idempotencyKey: msgKey,
      metadataSafe: { length: cleanText.length },
    });

    if (savedCustomer.duplicate) {
      return {
        conversation: conv,
        shipment,
        replyMessages: [
          {
            text: 'We already received that message and are processing it.',
          },
        ],
        duplicateMessage: true,
        actionExecuted: false,
      };
    }

    await this.store.addTimelineEvent({
      shipmentId: shipment.id,
      eventType: 'CUSTOMER_RESPONSE',
      actor: 'customer',
      status: 'INFO',
      summary: `Customer replied in ${detectedLang}.`,
      metadataSafe: { conversationId: conv.id, language: detectedLang, maskedPreview: maskPiiForLlm(cleanText).slice(0, 120) },
    });

    // 2. If already opted out, NEVER send automated sales/recovery messages
    if (conv.optedOut || shipment.optedOut) {
      const optOutReply = 'Automated messages are paused for this shipment as requested.';
      return {
        conversation: conv,
        shipment,
        replyMessages: [{ text: optOutReply }],
        duplicateMessage: false,
        actionExecuted: false,
      };
    }

    // 3. If taken over by human operator, store message and notify queue without AI overwriting
    if (conv.humanTakeover) {
      await this.store.addTimelineEvent({
        shipmentId: shipment.id,
        eventType: 'HUMAN_QUEUE_MESSAGE',
        actor: 'system',
        status: 'ATTENTION',
        summary: 'Customer message received while human operator controls the conversation.',
        metadataSafe: { conversationId: conv.id },
      });
      return {
        conversation: conv,
        shipment,
        replyMessages: [
          {
            text: 'Your message has been shared with our support specialist handling this shipment.',
          },
        ],
        duplicateMessage: false,
        actionExecuted: false,
      };
    }

    // 4. Security check: prompt injection scan
    const injection = detectPromptInjection(cleanText);
    if (injection.flagged) {
      await this.store.addAuditLog({
        actorUserId: null,
        actorLabel: 'prompt-guard',
        actorRole: 'SYSTEM',
        action: 'PROMPT_INJECTION_FLAGGED',
        resourceType: 'CONVERSATION',
        resourceId: conv.id,
        metadataSafe: { matchesCount: injection.matches.length },
        ipHash: null,
      });
    }

    // 5. Call provider-independent AI (Groq) with PII-masked history, fallback to deterministic engine
    const started = Date.now();
    const history = await this.store.listMessages(conv.id);
    const today = todayIso();
    const systemPrompt = buildSystemPrompt({
      shipment,
      brandName: brand.name,
      brandConfig: brand.configuration,
      conversation: conv,
      todayIsoDate: today,
      detectedLanguage: detectedLang,
      injectionFlagged: injection.flagged,
    });

    const groqRes = await callGroqDecision({
      systemPrompt,
      history: history.slice(0, -1), // exclude just-inserted message to avoid dup
      latestCustomerMessage: cleanText,
    });

    let decision: AgentDecisionOutput;
    let usedFallback = false;
    let provider = 'groq';
    let model: string | null = getEnv().GROQ_MODEL;
    let latencyMs = groqRes.latencyMs;

    if (groqRes.ok && groqRes.output) {
      decision = groqRes.output;
    } else {
      usedFallback = true;
      provider = 'deterministic-fallback';
      model = null;
      const detStart = Date.now();
      decision = runDeterministicDecision({
        message: cleanText,
        shipment,
        brandConfig: brand.configuration,
        conversation: conv,
        todayIsoDate: today,
      });
      latencyMs = Date.now() - detStart;
    }

    // 6. DETERMINISTIC BACKEND GUARDRAILS (AI never bypasses these rules!)
    const validationNotes: string[] = [];
    let validationPassed = true;

    // Force STOP handling even if LLM missed it
    const detCheck = runDeterministicDecision({
      message: cleanText,
      shipment,
      brandConfig: brand.configuration,
      conversation: conv,
      todayIsoDate: today,
    });
    if (detCheck.proposedAction === 'RECORD_OPT_OUT') {
      decision = detCheck;
      validationNotes.push('STOP opt-out enforced by deterministic guardrail.');
    }

    // Reject fabricated promises in LLM output
    if (/\b(100%\s*refund|guaranteed\s*delivery|free\s*coupon|payment\s*confirmed|discount\s+applied|10%\s*off)\b/i.test(decision.replyText)) {
      validationPassed = false;
      validationNotes.push('Blocked unverified promise in AI reply — reverted to deterministic safe reply.');
      decision = detCheck;
    }

    // Validate IST 0..3 day & no-Sunday reschedule rule
    if (decision.extractedData.preferredDate) {
      const dateCheck = validateRescheduleDateIst(decision.extractedData.preferredDate, today);
      if (!dateCheck.valid) {
        validationPassed = false;
        validationNotes.push(dateCheck.message || `Rejected invalid date ${decision.extractedData.preferredDate}.`);
        decision = detCheck;
      }
    }

    // Validate PIN code format AND query TMS /v1/pincodes/{pincode} when provided
    const addr = decision.extractedData.address;
    let serviceabilityStatus: 'VERIFIED_SERVICEABLE' | 'UNSERVICEABLE' | 'UNVERIFIED' = 'UNVERIFIED';
    if (addr?.pincode) {
      if (!isValidIndianPincodeFormat(addr.pincode)) {
        validationPassed = false;
        validationNotes.push(`Invalid PIN code format: ${addr.pincode}`);
        decision = detCheck;
      } else {
        const svc = await this.tmsService.checkPincode(addr.pincode, conv.dataSource, params.evalTmsApiKey);
        if (!svc.valid) {
          validationPassed = false;
          validationNotes.push(svc.note);
          decision = detCheck;
        } else if (svc.source !== 'UNVERIFIED' && !svc.serviceable) {
          serviceabilityStatus = 'UNSERVICEABLE';
          validationPassed = false;
          validationNotes.push(svc.note);
          decision = {
            ...detCheck,
            proposedAction: 'ASK_CLARIFICATION',
            requiresConfirmation: false,
            customerConfirmed: false,
            replyText: `Sorry, PIN code ${addr.pincode} is currently not serviceable by Dellivery. Please provide another serviceable 6-digit PIN code or confirm if you would like to cancel/return the order.`,
          };
        } else {
          serviceabilityStatus = svc.serviceable ? 'VERIFIED_SERVICEABLE' : 'UNVERIFIED';
          validationNotes.push(svc.note);
        }
      }
    }

    // Enforce deterministic confirmation promotion when a pending action already exists and customer explicitly says YES.
    if (conv.pendingActionJson && detCheck.customerConfirmed && !detCheck.extractedData.isConfirmationNo && !detCheck.extractedData.isMindChange) {
      const rawPending = conv.pendingActionJson.actionType;
      const promotedAction: AgentDecisionOutput['proposedAction'] =
        rawPending === 'OFFER_PREPAID'
          ? 'SWITCH_TO_PREPAID'
          : rawPending === 'UPDATE_ADDRESS'
          ? 'UPDATE_ADDRESS'
          : rawPending === 'CONFIRM_RTO'
          ? 'CONFIRM_RTO'
          : 'SCHEDULE_REATTEMPT';
      decision = {
        ...decision,
        proposedAction: promotedAction,
        customerConfirmed: true,
        requiresConfirmation: false,
      };
      validationNotes.push(`Explicit customer confirmation recognized deterministically for ${promotedAction}.`);
    }

    // Enforce confirmation gate before executable TMS actions
    const isExecutableAction =
      decision.proposedAction === 'SCHEDULE_REATTEMPT' ||
      decision.proposedAction === 'UPDATE_ADDRESS' ||
      decision.proposedAction === 'CONFIRM_RTO' ||
      decision.proposedAction === 'SWITCH_TO_PREPAID';

    const buildSafeConfirmationPrompt = (lang: LanguageCode, pendingSummary: string): string => {
      if (lang === 'HI') {
        return `कृपया पुष्टि करें: क्या मैं ${pendingSummary} के लिए आगे बढ़ूं? (हाँ / नहीं लिखें)`;
      }
      if (lang === 'HINGLISH') {
        return `Please confirm karein: kya main ${pendingSummary} ke liye aage badhoon? (YES / NO reply karein)`;
      }
      if (lang === 'TA') {
        return `தயவுசெய்து உறுதிப்படுத்தவும்: ${pendingSummary} செய்யலாமா? (ஆம் / இல்லை என பதிலளிக்கவும்)`;
      }
      return `Please confirm: shall I go ahead to ${pendingSummary}? Reply YES to confirm or NO to change.`;
    };

    // Enforce two-turn confirmation gate: NEVER allow an executable TMS action before a pendingActionJson
    // was explicitly staged AND confirmed on a subsequent turn — even if the LLM erroneously sets customerConfirmed=true.
    if (isExecutableAction && (!decision.customerConfirmed || !conv.pendingActionJson)) {
      validationPassed = false;
      validationNotes.push(
        !conv.pendingActionJson
          ? 'Blocked single-turn TMS write — staged pending confirmation before executing.'
          : 'Blocked unconfirmed TMS write — explicit customer confirmation required.'
      );
      decision.proposedAction = 'REQUEST_CONFIRMATION';
      decision.requiresConfirmation = true;
      decision.customerConfirmed = false;
      const pendingDesc =
        conv.pendingActionJson?.summary ||
        (decision.extractedData.preferredDate && decision.extractedData.preferredSlot
          ? `schedule re-attempt on ${decision.extractedData.preferredDate} (${decision.extractedData.preferredSlot})`
          : decision.extractedData.address?.pincode
          ? `update delivery address to PIN ${decision.extractedData.address.pincode}`
          : decision.extractedData.wantsPrepaid
          ? `switch shipment ${shipment.awb} to online prepaid`
          : 'update your delivery instructions');
      decision.replyText = buildSafeConfirmationPrompt(decision.detectedLanguage, pendingDesc);
    }

    // Prevent LLM from falsely claiming a delivery action is already scheduled/confirmed before TMS write-back runs.
    // Normalize Unicode curly apostrophes/quotes and non-breaking/en/em dashes before checking.
    const normalizedReplyForCheck = decision.replyText
      .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
      .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015]/g, '-');
    const prematureCompletionRe = /\b(will be re-?attempted|has been scheduled|is (?:now )?scheduled|re-?attempt (?:is )?(?:scheduled|confirmed)|scheduled a re-?attempt|address (?:has been |is )?updated|order (?:has been |is )?cancelled|rto confirmed|(?:we|i)'ve scheduled|(?:we|i) have scheduled|(?:we|i)'ve updated|(?:we|i) have updated|already scheduled)\b/i;
    if (
      (!isExecutableAction || !decision.customerConfirmed || !conv.pendingActionJson) &&
      prematureCompletionRe.test(normalizedReplyForCheck)
    ) {
      validationPassed = false;
      validationNotes.push('Blocked premature completion claim before TMS write-back succeeded.');
      const pendingDesc =
        conv.pendingActionJson?.summary ||
        (decision.extractedData.preferredDate && decision.extractedData.preferredSlot
          ? `schedule re-attempt on ${decision.extractedData.preferredDate} (${decision.extractedData.preferredSlot})`
          : 'update your delivery instructions');
      decision.replyText = buildSafeConfirmationPrompt(decision.detectedLanguage, pendingDesc);
      if (decision.proposedAction === 'NONE' || decision.proposedAction === 'ASK_CLARIFICATION') {
        if (decision.extractedData.preferredDate && decision.extractedData.preferredSlot) {
          decision.proposedAction = 'REQUEST_CONFIRMATION';
          decision.requiresConfirmation = true;
        }
      }
    }

    // Block disallowed brand actions (only allow prepaid when brand or live TMS explicitly supports it)
    if (
      (decision.proposedAction === 'OFFER_PREPAID' || decision.proposedAction === 'SWITCH_TO_PREPAID') &&
      !brand.configuration.allowPrepaidOffer &&
      !brand.configuration.tmsSupportsPrepaid &&
      conv.dataSource === 'DEMO_SANDBOX'
    ) {
      validationPassed = false;
      validationNotes.push('Prepaid conversion blocked by brand configuration.');
      decision = detCheck;
    }

    // 7. Merge extracted conversation state
    const mergedExtracted: ExtractedConversationState = {
      ...(conv.extractedStateJson ?? {}),
      ndrReason: decision.classifiedReason,
      ...(decision.extractedData.preferredDate ? { preferredDate: decision.extractedData.preferredDate } : {}),
      ...(decision.extractedData.preferredSlot ? { preferredSlot: decision.extractedData.preferredSlot } : {}),
      ...(decision.extractedData.address
        ? { address: { ...(conv.extractedStateJson?.address ?? {}), ...decision.extractedData.address } }
        : {}),
      ...(decision.extractedData.orderRecognized ? { orderRecognized: decision.extractedData.orderRecognized } : {}),
      ...(decision.extractedData.wantsPrepaid !== undefined ? { wantsPrepaid: decision.extractedData.wantsPrepaid } : {}),
      ...(decision.extractedData.optOutRequested ? { optOutRequested: true } : {}),
      abuseCount: (conv.extractedStateJson?.abuseCount ?? 0) + (decision.extractedData.isAbusive ? 1 : 0),
    };

    // Persist structured decision log and timeline event in parallel
    await Promise.all([
      this.store.addDecision({
        conversationId: conv.id,
        provider,
        model,
        usedFallback,
        detectedLanguage: decision.detectedLanguage,
        detectedIntent: decision.detectedIntent,
        classifiedReason: decision.classifiedReason,
        confidence: decision.confidence,
        extractedData: decision.extractedData as Record<string, unknown>,
        missingFields: decision.missingFields,
        proposedAction: decision.proposedAction,
        validationPassed,
        validationNotes,
        requiresConfirm: decision.requiresConfirmation,
        customerConfirmed: decision.customerConfirmed,
        escalate: decision.escalate,
        escalationReason: decision.escalationReason ?? null,
        reasoningSummary: decision.reasoningSummary,
        latencyMs: latencyMs || Date.now() - started,
      }),
      this.store.addTimelineEvent({
        shipmentId: shipment.id,
        eventType: 'AGENT_DECISION',
        actor: usedFallback ? 'deterministic_engine' : `ai_${provider}`,
        status: validationPassed ? 'INFO' : 'ATTENTION',
        summary: `${decision.detectedIntent} → ${decision.proposedAction}`,
        metadataSafe: { confidence: decision.confidence, validationNotes },
      }),
    ]);

    // 8. Execute permitted outcome
    let replyText = decision.replyText;
    let actionExecuted = false;
    let tmsStatus: string | undefined;
    let nextPending: PendingActionState | null = conv.pendingActionJson;
    let nextConvStatus = conv.status;
    let nextShipmentStatus = shipment.status;
    let nextOutcome = shipment.recoveryOutcome;

    if (decision.proposedAction === 'RECORD_OPT_OUT') {
      const now = new Date().toISOString();
      await this.store.cancelPendingRemindersForConversation(conv.id, 'CANCELLED_OPT_OUT', 'Customer requested STOP/opt-out');

      // Execute documented POST /v1/shipments/{awb}/opt-out!
      const optOpKey = `ndr-${shipment.awb}-${conv.id.slice(-8)}-RECORD_OPT_OUT`;
      const wbOpt = await this.tmsService.executeIdempotentWriteBack({
        shipmentId: shipment.id,
        awb: shipment.awb,
        dataSource: conv.dataSource,
        recoveryActionId: null,
        operationKey: optOpKey,
        actionType: 'RECORD_OPT_OUT',
        payload: {},
        apiKeyOverride: params.evalTmsApiKey,
      });
      tmsStatus = wbOpt.operation.status;

      await this.store.updateConversation(conv.id, {
        status: 'OPTED_OUT',
        optedOut: true,
        pendingActionJson: null,
        extractedStateJson: mergedExtracted,
        closedAt: now,
        language: decision.detectedLanguage,
      });
      await this.store.updateShipment(shipment.id, {
        status: 'OPTED_OUT',
        recoveryOutcome: 'OPTED_OUT',
        optedOut: true,
        optedOutAt: now,
        language: decision.detectedLanguage,
      });
      await this.store.addTimelineEvent({
        shipmentId: shipment.id,
        eventType: 'OPT_OUT_RECORDED',
        actor: 'ai_agent',
        status: 'ATTENTION',
        summary: `STOP opt-out persisted, reminders cancelled, TMS opt-out status: ${wbOpt.operation.status}.`,
        metadataSafe: { conversationId: conv.id, tmsStatus: wbOpt.operation.status },
      });
      nextConvStatus = 'OPTED_OUT';
      nextPending = null;
    } else if (decision.proposedAction === 'CLOSE_POLITELY') {
      const now = new Date().toISOString();
      await this.store.cancelPendingRemindersForConversation(conv.id, 'CANCELLED_POLICY', 'Closed politely after abusive message');
      await this.store.createEscalation({
        shipmentId: shipment.id,
        conversationId: conv.id,
        reason: decision.escalationReason || 'Abusive message — closed politely with no write-back',
        priority: 'MEDIUM',
      });
      await this.store.updateConversation(conv.id, {
        status: 'CLOSED',
        pendingActionJson: null,
        extractedStateJson: mergedExtracted,
        closedAt: now,
        language: decision.detectedLanguage,
      });
      await this.store.updateShipment(shipment.id, {
        status: 'ESCALATED',
        recoveryOutcome: 'ESCALATED',
        language: decision.detectedLanguage,
      });
      nextConvStatus = 'CLOSED';
      nextPending = null;
    } else if (decision.escalate || decision.proposedAction === 'ESCALATE_HUMAN') {
      await this.store.cancelPendingRemindersForConversation(conv.id, 'CANCELLED_POLICY', 'Escalated to human queue');
      await this.store.createEscalation({
        shipmentId: shipment.id,
        conversationId: conv.id,
        reason: decision.escalationReason || decision.reasoningSummary,
        priority: decision.classifiedReason === 'ORDER_NOT_PLACED' ? 'HIGH' : 'MEDIUM',
      });
      nextConvStatus = 'ESCALATED';
      nextShipmentStatus = 'ESCALATED';
      nextOutcome = 'ESCALATED';
      nextPending = null;
      await this.store.updateConversation(conv.id, {
        status: nextConvStatus,
        pendingActionJson: null,
        extractedStateJson: mergedExtracted,
        language: decision.detectedLanguage,
      });
      await this.store.updateShipment(shipment.id, {
        status: nextShipmentStatus,
        recoveryOutcome: nextOutcome,
        language: decision.detectedLanguage,
      });
      await this.store.addTimelineEvent({
        shipmentId: shipment.id,
        eventType: 'ESCALATED_HUMAN',
        actor: 'ai_agent',
        status: 'ATTENTION',
        summary: `Escalated to human queue: ${decision.escalationReason || decision.detectedIntent}`,
        metadataSafe: { conversationId: conv.id },
      });
    } else if (decision.proposedAction === 'REQUEST_CONFIRMATION' && decision.requiresConfirmation) {
      // Stage pending action waiting for explicit customer YES
      const inferredAction: RecoveryActionType =
        decision.detectedIntent.includes('PREPAID')
          ? 'OFFER_PREPAID'
          : decision.detectedIntent.includes('REFUSAL')
          ? 'CONFIRM_RTO'
          : decision.detectedIntent.includes('ADDRESS') || mergedExtracted.address?.pincode
          ? 'UPDATE_ADDRESS'
          : 'SCHEDULE_REATTEMPT';

      const payload: Record<string, unknown> =
        inferredAction === 'OFFER_PREPAID'
          ? { mode: 'prepaid' }
          : inferredAction === 'UPDATE_ADDRESS'
          ? {
              address: {
                line1: mergedExtracted.address?.houseNumber,
                landmark: mergedExtracted.address?.landmark ?? '',
                city: mergedExtracted.address?.city ?? shipment.originalAddress?.city ?? '',
                pincode: mergedExtracted.address?.pincode,
              },
              serviceability: serviceabilityStatus,
            }
          : inferredAction === 'CONFIRM_RTO'
          ? { reason: mergedExtracted.orderRecognized === 'NO' ? 'Customer says not ordered' : 'Customer refused delivery' }
          : { date: mergedExtracted.preferredDate, slot: mergedExtracted.preferredSlot };

      const summary =
        inferredAction === 'OFFER_PREPAID'
          ? `Switch ${shipment.awb} to online prepaid`
          : inferredAction === 'UPDATE_ADDRESS'
          ? `Update address to PIN ${mergedExtracted.address?.pincode}`
          : inferredAction === 'CONFIRM_RTO'
          ? `Confirm RTO return for ${shipment.awb}`
          : `Schedule re-attempt for ${mergedExtracted.preferredDate} (${mergedExtracted.preferredSlot})`;

      nextPending = {
        actionType: inferredAction,
        summary,
        payload,
        proposedAt: new Date().toISOString(),
        serviceability: serviceabilityStatus,
      };
      nextConvStatus = 'AWAITING_CONFIRMATION';
      nextShipmentStatus = 'PENDING_CONFIRMATION';
      await this.store.updateConversation(conv.id, {
        status: nextConvStatus,
        pendingActionJson: nextPending,
        extractedStateJson: mergedExtracted,
        language: decision.detectedLanguage,
      });
      await this.store.updateShipment(shipment.id, {
        status: nextShipmentStatus,
        language: decision.detectedLanguage,
        ...(inferredAction === 'UPDATE_ADDRESS' ? { serviceability: serviceabilityStatus } : {}),
      });
      await this.store.addTimelineEvent({
        shipmentId: shipment.id,
        eventType: 'CONFIRMATION_REQUESTED',
        actor: 'ai_agent',
        status: 'INFO',
        summary: `Awaiting explicit confirmation: ${summary}`,
        metadataSafe: { actionType: inferredAction },
      });
    } else if (isExecutableAction && decision.customerConfirmed && conv.pendingActionJson) {
      // Execute verified, idempotent TMS write-back!
      const rawAct = conv.pendingActionJson.actionType;
      const tmsActionType: TmsWriteActionType =
        rawAct === 'OFFER_PREPAID'
          ? 'SWITCH_TO_PREPAID'
          : (rawAct as TmsWriteActionType);
      const opKey = `ndr-${shipment.awb}-${conv.id.slice(-8)}-${tmsActionType}-${sha256Hex(JSON.stringify(conv.pendingActionJson.payload)).slice(0, 8)}`;

      const { action } = await this.store.createRecoveryAction({
        shipmentId: shipment.id,
        conversationId: conv.id,
        actionType: rawAct,
        payload: conv.pendingActionJson.payload,
        customerConfirmed: true,
        confirmedAt: new Date().toISOString(),
        status: 'CONFIRMED',
        operationKey: opKey,
      });

      const wb = await this.tmsService.executeIdempotentWriteBack({
        shipmentId: shipment.id,
        awb: shipment.awb,
        dataSource: conv.dataSource,
        recoveryActionId: action.id,
        operationKey: opKey,
        actionType: tmsActionType,
        payload: conv.pendingActionJson.payload,
        apiKeyOverride: params.evalTmsApiKey,
      });

      actionExecuted = true;
      tmsStatus = wb.operation.status;

      if (wb.ok) {
        const now = new Date().toISOString();
        await this.store.updateRecoveryAction(action.id, { status: wb.reconciled ? 'RECONCILED_SUCCESS' : 'EXECUTED' });
        await this.store.cancelPendingRemindersForConversation(conv.id, 'CANCELLED_RESOLVED', 'Conversation resolved via confirmed action');

        nextConvStatus = 'RESOLVED';
        nextPending = null;
        nextShipmentStatus =
          tmsActionType === 'UPDATE_ADDRESS'
            ? 'ADDRESS_UPDATED'
            : tmsActionType === 'CONFIRM_RTO'
            ? 'RTO_CONFIRMED'
            : 'REATTEMPT_SCHEDULED';
        nextOutcome = nextShipmentStatus;

        await this.store.updateShipment(shipment.id, {
          status: nextShipmentStatus,
          recoveryOutcome: nextOutcome,
          resolvedAt: now,
          lastTmsSyncAt: now,
          language: decision.detectedLanguage,
          ...(tmsActionType === 'UPDATE_ADDRESS' && mergedExtracted.address
            ? { updatedAddress: mergedExtracted.address as StructuredAddress, serviceability: conv.pendingActionJson.serviceability ?? 'UNVERIFIED' }
            : {}),
        });
        await this.store.updateConversation(conv.id, {
          status: 'RESOLVED',
          pendingActionJson: null,
          extractedStateJson: mergedExtracted,
          closedAt: now,
          language: decision.detectedLanguage,
        });

        const modeNote = wb.operation.dataSource === 'DEMO_SANDBOX' ? ' (recorded in demo sandbox — live TMS pending)' : '';
        const linkNote = wb.paymentLink ? ` Payment link: ${wb.paymentLink}` : '';
        replyText = `${decision.replyText} Status: ${nextShipmentStatus}${linkNote}${modeNote}.`;
      } else {
        await this.store.updateRecoveryAction(action.id, { status: 'TMS_FAILED' });
        await this.store.createEscalation({
          shipmentId: shipment.id,
          conversationId: conv.id,
          reason: `TMS write-back failed for ${tmsActionType}: ${wb.errorMessage ?? 'unknown error'}`,
          priority: 'HIGH',
        });
        nextConvStatus = 'ESCALATED';
        nextShipmentStatus = 'ESCALATED';
        await this.store.updateConversation(conv.id, {
          status: 'ESCALATED',
          pendingActionJson: conv.pendingActionJson,
          extractedStateJson: mergedExtracted,
          language: decision.detectedLanguage,
        });
        await this.store.updateShipment(shipment.id, {
          status: 'ESCALATED',
          language: decision.detectedLanguage,
        });
        replyText = `Thank you for confirming. However, our courier system could not confirm the update right now (${wb.errorMessage ?? 'temporary error'}). Our operations team has been alerted to complete it safely without duplicate updates.`;
      }
    } else {
      // Mind-change or clarification
      if (decision.extractedData.isConfirmationNo || decision.extractedData.isMindChange) {
        nextPending = null;
      }
      nextConvStatus = 'AWAITING_CUSTOMER';
      await this.store.updateConversation(conv.id, {
        status: nextConvStatus,
        pendingActionJson: nextPending,
        extractedStateJson: mergedExtracted,
        language: decision.detectedLanguage,
      });
      await this.store.updateShipment(shipment.id, {
        language: decision.detectedLanguage,
        ...(shipment.status === 'PENDING_CONFIRMATION' && nextPending === null ? { status: 'CONTACTING' } : {}),
      });
    }

    // 9. Persist assistant reply (idempotent per customer message so retry on socket drop cannot duplicate)
    await this.store.addMessage({
      conversationId: conv.id,
      sender: 'AI_AGENT',
      text: replyText,
      maskedText: maskPiiForLlm(replyText),
      language: decision.detectedLanguage,
      idempotencyKey: `ai-reply:${conv.id}:${savedCustomer.message.id}`,
      metadataSafe: { provider, usedFallback, actionExecuted, tmsStatus },
    });
    invalidateServerCache('dashboard:');
    invalidateServerCache('tms-ops:');

    safeLog('info', 'agent_turn_completed', {
      conversationId: conv.id,
      awb: shipment.awb,
      provider,
      usedFallback,
      intent: decision.detectedIntent,
      actionExecuted,
      tmsStatus,
    });

    const [finalConv, finalShipment] = await Promise.all([
      this.store.getConversationById(conv.id),
      this.store.getShipmentById(shipment.id),
    ]);

    return {
      conversation: finalConv ?? conv,
      shipment: finalShipment ?? shipment,
      replyMessages: [{ text: replyText }],
      duplicateMessage: false,
      actionExecuted,
      tmsStatus,
    };
  }
}
