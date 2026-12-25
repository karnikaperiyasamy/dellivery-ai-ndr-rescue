import { z } from 'zod';

export const languageCodeSchema = z.enum(['EN', 'HI', 'HINGLISH', 'TA']);

export const ndrReasonSchema = z.enum([
  'CUSTOMER_UNAVAILABLE',
  'WRONG_ADDRESS',
  'ORDER_NOT_PLACED',
  'DELIVERY_REFUSED',
  'SLOT_REQUESTED',
  'CUSTOMER_UNREACHABLE',
  'OTHER',
]);

export const proposedActionSchema = z.enum([
  'SCHEDULE_REATTEMPT',
  'UPDATE_ADDRESS',
  'CONFIRM_RTO',
  'SWITCH_TO_PREPAID',
  'OFFER_PREPAID',
  'ESCALATE_HUMAN',
  'RECORD_OPT_OUT',
  'CLOSE_POLITELY',
  'ASK_CLARIFICATION',
  'REQUEST_CONFIRMATION',
  'NONE',
]);

export const structuredAddressSchema = z.object({
  houseNumber: z.string().optional(),
  street: z.string().optional(),
  area: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
  landmark: z.string().optional(),
});

export const agentDecisionOutputSchema = z.object({
  detectedLanguage: languageCodeSchema,
  detectedIntent: z.string().min(1).max(80),
  classifiedReason: ndrReasonSchema,
  confidence: z.number().min(0).max(1),
  extractedData: z
    .object({
      preferredDate: z.string().optional(),
      preferredSlot: z.string().optional(),
      address: structuredAddressSchema.optional(),
      orderRecognized: z.enum(['YES', 'HOUSEHOLD_MEMBER', 'NO', 'UNSURE']).optional(),
      wantsPrepaid: z.boolean().optional(),
      optOutRequested: z.boolean().optional(),
      isConfirmationYes: z.boolean().optional(),
      isConfirmationNo: z.boolean().optional(),
      isAbusive: z.boolean().optional(),
      isOffTopic: z.boolean().optional(),
      isMindChange: z.boolean().optional(),
    })
    .default({}),
  missingFields: z.array(z.string()).default([]),
  proposedAction: proposedActionSchema,
  requiresConfirmation: z.boolean().default(false),
  customerConfirmed: z.boolean().default(false),
  escalate: z.boolean().default(false),
  escalationReason: z.string().nullable().optional(),
  reasoningSummary: z.string().min(1).max(400),
  replyText: z.string().min(1).max(1200),
});

export type AgentDecisionOutput = z.infer<typeof agentDecisionOutputSchema>;
