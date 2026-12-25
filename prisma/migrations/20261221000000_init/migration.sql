-- CreateSchema / Initial Migration for Dellivery AI – Intelligent NDR Rescue Platform
-- Compatible with Neon PostgreSQL (Prisma ORM)

CREATE TYPE "DataSource" AS ENUM ('LIVE_TMS', 'DEMO_SANDBOX', 'EVAL_API');
CREATE TYPE "RoleName" AS ENUM ('ADMIN', 'OPS_MANAGER', 'AGENT_OPERATOR', 'VIEWER');
CREATE TYPE "LanguageCode" AS ENUM ('EN', 'HI', 'HINGLISH', 'TA');
CREATE TYPE "NdrReason" AS ENUM ('CUSTOMER_UNAVAILABLE', 'WRONG_ADDRESS', 'ORDER_NOT_PLACED', 'DELIVERY_REFUSED', 'SLOT_REQUESTED', 'CUSTOMER_UNREACHABLE', 'OTHER');
CREATE TYPE "ShipmentStatus" AS ENUM ('NDR_OPEN', 'CONTACTING', 'PENDING_CONFIRMATION', 'REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'RTO_CONFIRMED', 'ESCALATED', 'CLOSED_NO_RESPONSE', 'OPTED_OUT');
CREATE TYPE "ConversationStatus" AS ENUM ('OPEN', 'AWAITING_CUSTOMER', 'AWAITING_CONFIRMATION', 'HUMAN_TAKEOVER', 'ESCALATED', 'RESOLVED', 'CLOSED', 'OPTED_OUT');
CREATE TYPE "MessageSender" AS ENUM ('CUSTOMER', 'AI_AGENT', 'HUMAN_OPERATOR', 'SYSTEM');
CREATE TYPE "RecoveryOutcome" AS ENUM ('PENDING', 'REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'RTO_CONFIRMED', 'ESCALATED', 'NO_RESPONSE', 'OPTED_OUT', 'FAILED');
CREATE TYPE "RecoveryActionType" AS ENUM ('SCHEDULE_REATTEMPT', 'UPDATE_ADDRESS', 'CONFIRM_RTO', 'OFFER_PREPAID', 'ESCALATE_HUMAN', 'SEND_REMINDER', 'RECORD_OPT_OUT');
CREATE TYPE "TmsOperationStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'SUCCEEDED', 'FAILED', 'RECONCILE_REQUIRED', 'RECONCILED_SUCCESS', 'RECONCILED_NOT_APPLIED', 'SKIPPED_DUPLICATE');
CREATE TYPE "ReminderStatus" AS ENUM ('SCHEDULED', 'SENT', 'CANCELLED_OPT_OUT', 'CANCELLED_RESOLVED', 'CANCELLED_POLICY', 'FAILED');
CREATE TYPE "EscalationStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED');
CREATE TYPE "EscalationPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

CREATE TABLE "Role" (
  "id" TEXT NOT NULL,
  "name" "RoleName" NOT NULL,
  "description" TEXT NOT NULL,
  "permissions" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Role_name_key" ON "Role"("name");

CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_roleId_idx" ON "User"("roleId");

CREATE TABLE "Brand" (
  "id" TEXT NOT NULL,
  "externalId" TEXT,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Brand_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Brand_externalId_key" ON "Brand"("externalId");
CREATE UNIQUE INDEX "Brand_name_key" ON "Brand"("name");
CREATE UNIQUE INDEX "Brand_slug_key" ON "Brand"("slug");

CREATE TABLE "BrandConfiguration" (
  "id" TEXT NOT NULL,
  "brandId" TEXT NOT NULL,
  "allowedLanguages" "LanguageCode"[] DEFAULT ARRAY['EN', 'HI', 'HINGLISH', 'TA']::"LanguageCode"[],
  "communicationTone" TEXT NOT NULL DEFAULT 'EMPATHETIC_PROFESSIONAL',
  "allowedActions" JSONB NOT NULL,
  "maxReminders" INTEGER NOT NULL DEFAULT 1,
  "reminderDelayMinutes" INTEGER NOT NULL DEFAULT 180,
  "escalationThreshold" INTEGER NOT NULL DEFAULT 2,
  "allowPrepaidOffer" BOOLEAN NOT NULL DEFAULT false,
  "tmsSupportsPrepaid" BOOLEAN NOT NULL DEFAULT false,
  "rtoCostEstimateInr" INTEGER NOT NULL DEFAULT 175,
  "customGreetingNote" TEXT,
  "updatedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BrandConfiguration_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BrandConfiguration_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BrandConfiguration_brandId_key" ON "BrandConfiguration"("brandId");

CREATE TABLE "Shipment" (
  "id" TEXT NOT NULL,
  "externalShipmentId" TEXT,
  "awb" TEXT NOT NULL,
  "brandId" TEXT NOT NULL,
  "dataSource" "DataSource" NOT NULL DEFAULT 'DEMO_SANDBOX',
  "customerNameMasked" TEXT NOT NULL,
  "customerPhoneHash" TEXT,
  "customerPhoneEnc" TEXT,
  "orderAmountInr" INTEGER NOT NULL DEFAULT 0,
  "paymentMode" TEXT NOT NULL DEFAULT 'COD',
  "attemptCount" INTEGER NOT NULL DEFAULT 1,
  "ndrReason" "NdrReason" NOT NULL DEFAULT 'OTHER',
  "language" "LanguageCode" NOT NULL DEFAULT 'EN',
  "status" "ShipmentStatus" NOT NULL DEFAULT 'NDR_OPEN',
  "recoveryOutcome" "RecoveryOutcome" NOT NULL DEFAULT 'PENDING',
  "originalAddress" JSONB,
  "updatedAddress" JSONB,
  "serviceability" TEXT NOT NULL DEFAULT 'UNVERIFIED',
  "optedOut" BOOLEAN NOT NULL DEFAULT false,
  "optedOutAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "lastTmsSyncAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Shipment_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Shipment_awb_key" ON "Shipment"("awb");
CREATE INDEX "Shipment_brandId_idx" ON "Shipment"("brandId");
CREATE INDEX "Shipment_dataSource_status_idx" ON "Shipment"("dataSource", "status");
CREATE INDEX "Shipment_ndrReason_idx" ON "Shipment"("ndrReason");
CREATE INDEX "Shipment_language_idx" ON "Shipment"("language");
CREATE INDEX "Shipment_recoveryOutcome_idx" ON "Shipment"("recoveryOutcome");
CREATE INDEX "Shipment_updatedAt_idx" ON "Shipment"("updatedAt");

CREATE TABLE "NDRRecord" (
  "id" TEXT NOT NULL,
  "externalNdrId" TEXT,
  "shipmentId" TEXT NOT NULL,
  "dataSource" "DataSource" NOT NULL DEFAULT 'DEMO_SANDBOX',
  "reason" "NdrReason" NOT NULL,
  "rawReasonText" TEXT,
  "attemptNumber" INTEGER NOT NULL DEFAULT 1,
  "failedAt" TIMESTAMP(3) NOT NULL,
  "courierRemark" TEXT,
  "rawPayloadSafe" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NDRRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NDRRecord_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "NDRRecord_externalNdrId_key" ON "NDRRecord"("externalNdrId");
CREATE INDEX "NDRRecord_shipmentId_idx" ON "NDRRecord"("shipmentId");
CREATE INDEX "NDRRecord_reason_idx" ON "NDRRecord"("reason");
CREATE INDEX "NDRRecord_failedAt_idx" ON "NDRRecord"("failedAt");

CREATE TABLE "Conversation" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "dataSource" "DataSource" NOT NULL DEFAULT 'DEMO_SANDBOX',
  "status" "ConversationStatus" NOT NULL DEFAULT 'OPEN',
  "language" "LanguageCode" NOT NULL DEFAULT 'EN',
  "humanTakeover" BOOLEAN NOT NULL DEFAULT false,
  "takenOverBy" TEXT,
  "optedOut" BOOLEAN NOT NULL DEFAULT false,
  "pendingActionJson" JSONB,
  "extractedStateJson" JSONB,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  "evalTmsApiKeyHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Conversation_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Conversation_shipmentId_idx" ON "Conversation"("shipmentId");
CREATE INDEX "Conversation_status_idx" ON "Conversation"("status");
CREATE INDEX "Conversation_dataSource_idx" ON "Conversation"("dataSource");
CREATE INDEX "Conversation_lastMessageAt_idx" ON "Conversation"("lastMessageAt");

CREATE TABLE "ConversationMessage" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "sender" "MessageSender" NOT NULL,
  "text" TEXT NOT NULL,
  "maskedText" TEXT NOT NULL,
  "language" "LanguageCode" NOT NULL DEFAULT 'EN',
  "idempotencyKey" TEXT,
  "metadataSafe" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConversationMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConversationMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ConversationMessage_idempotencyKey_key" ON "ConversationMessage"("idempotencyKey");
CREATE INDEX "ConversationMessage_conversationId_createdAt_idx" ON "ConversationMessage"("conversationId", "createdAt");

CREATE TABLE "AgentDecision" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "model" TEXT,
  "usedFallback" BOOLEAN NOT NULL DEFAULT false,
  "detectedLanguage" "LanguageCode" NOT NULL,
  "detectedIntent" TEXT NOT NULL,
  "classifiedReason" "NdrReason" NOT NULL,
  "confidence" DOUBLE PRECISION NOT NULL,
  "extractedData" JSONB NOT NULL,
  "missingFields" TEXT[],
  "proposedAction" TEXT,
  "validationPassed" BOOLEAN NOT NULL DEFAULT true,
  "validationNotes" TEXT[],
  "requiresConfirm" BOOLEAN NOT NULL DEFAULT false,
  "customerConfirmed" BOOLEAN NOT NULL DEFAULT false,
  "escalate" BOOLEAN NOT NULL DEFAULT false,
  "escalationReason" TEXT,
  "reasoningSummary" TEXT NOT NULL,
  "latencyMs" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentDecision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentDecision_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AgentDecision_conversationId_createdAt_idx" ON "AgentDecision"("conversationId", "createdAt");
CREATE INDEX "AgentDecision_provider_idx" ON "AgentDecision"("provider");

CREATE TABLE "RecoveryAction" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "conversationId" TEXT,
  "actionType" "RecoveryActionType" NOT NULL,
  "payload" JSONB NOT NULL,
  "customerConfirmed" BOOLEAN NOT NULL DEFAULT false,
  "confirmedAt" TIMESTAMP(3),
  "operatorApproved" BOOLEAN,
  "approvedBy" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PROPOSED',
  "operationKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecoveryAction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RecoveryAction_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RecoveryAction_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RecoveryAction_operationKey_key" ON "RecoveryAction"("operationKey");
CREATE INDEX "RecoveryAction_shipmentId_idx" ON "RecoveryAction"("shipmentId");
CREATE INDEX "RecoveryAction_status_idx" ON "RecoveryAction"("status");

CREATE TABLE "TMSOperation" (
  "id" TEXT NOT NULL,
  "operationKey" TEXT NOT NULL,
  "externalRef" TEXT,
  "shipmentId" TEXT NOT NULL,
  "recoveryActionId" TEXT,
  "dataSource" "DataSource" NOT NULL DEFAULT 'DEMO_SANDBOX',
  "operationType" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "requestPayload" JSONB,
  "responseStatus" INTEGER,
  "responseSafe" JSONB,
  "status" "TmsOperationStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "reconciledAt" TIMESTAMP(3),
  "errorMessageSafe" TEXT,
  "durationMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TMSOperation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TMSOperation_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TMSOperation_recoveryActionId_fkey" FOREIGN KEY ("recoveryActionId") REFERENCES "RecoveryAction"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TMSOperation_operationKey_key" ON "TMSOperation"("operationKey");
CREATE INDEX "TMSOperation_shipmentId_idx" ON "TMSOperation"("shipmentId");
CREATE INDEX "TMSOperation_status_idx" ON "TMSOperation"("status");
CREATE INDEX "TMSOperation_dataSource_createdAt_idx" ON "TMSOperation"("dataSource", "createdAt");

CREATE TABLE "TmsRateLimitBucket" (
  "id" TEXT NOT NULL,
  "bucketKey" TEXT NOT NULL,
  "windowStart" TIMESTAMP(3) NOT NULL,
  "requestCount" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TmsRateLimitBucket_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TmsRateLimitBucket_bucketKey_windowStart_key" ON "TmsRateLimitBucket"("bucketKey", "windowStart");
CREATE INDEX "TmsRateLimitBucket_bucketKey_windowStart_idx" ON "TmsRateLimitBucket"("bucketKey", "windowStart");

CREATE TABLE "ShipmentTimelineEvent" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "actor" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "metadataSafe" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShipmentTimelineEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ShipmentTimelineEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ShipmentTimelineEvent_shipmentId_createdAt_idx" ON "ShipmentTimelineEvent"("shipmentId", "createdAt");
CREATE INDEX "ShipmentTimelineEvent_eventType_idx" ON "ShipmentTimelineEvent"("eventType");

CREATE TABLE "ReminderJob" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL DEFAULT 1,
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "status" "ReminderStatus" NOT NULL DEFAULT 'SCHEDULED',
  "sentAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReminderJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReminderJob_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReminderJob_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ReminderJob_conversationId_attemptNumber_key" ON "ReminderJob"("conversationId", "attemptNumber");
CREATE INDEX "ReminderJob_status_scheduledFor_idx" ON "ReminderJob"("status", "scheduledFor");

CREATE TABLE "HumanAssignment" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "conversationId" TEXT,
  "assigneeId" TEXT,
  "reason" TEXT NOT NULL,
  "priority" "EscalationPriority" NOT NULL DEFAULT 'MEDIUM',
  "status" "EscalationStatus" NOT NULL DEFAULT 'OPEN',
  "resolutionNote" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HumanAssignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HumanAssignment_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HumanAssignment_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "HumanAssignment_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "HumanAssignment_status_priority_idx" ON "HumanAssignment"("status", "priority");
CREATE INDEX "HumanAssignment_shipmentId_idx" ON "HumanAssignment"("shipmentId");

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL,
  "actorUserId" TEXT,
  "actorLabel" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "metadataSafe" JSONB,
  "ipHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "AuditLog_resourceType_resourceId_idx" ON "AuditLog"("resourceType", "resourceId");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

CREATE TABLE "EvaluationRun" (
  "id" TEXT NOT NULL,
  "datasetLabel" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "model" TEXT,
  "totalCases" INTEGER NOT NULL,
  "passedCases" INTEGER NOT NULL,
  "failedCases" INTEGER NOT NULL,
  "metricsByMetric" JSONB NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "EvaluationRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EvaluationResult" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "language" "LanguageCode" NOT NULL,
  "ndrReasonExpected" "NdrReason" NOT NULL,
  "ndrReasonPredicted" "NdrReason" NOT NULL,
  "intentExpected" TEXT NOT NULL,
  "intentPredicted" TEXT NOT NULL,
  "passed" BOOLEAN NOT NULL,
  "checks" JSONB NOT NULL,
  "failureReasons" TEXT[],
  "sampleInputSafe" TEXT NOT NULL,
  "sampleOutputSafe" TEXT NOT NULL,
  "latencyMs" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EvaluationResult_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EvaluationResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "EvaluationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "EvaluationResult_runId_passed_idx" ON "EvaluationResult"("runId", "passed");
CREATE INDEX "EvaluationResult_language_idx" ON "EvaluationResult"("language");
