import { PrismaClient } from '@prisma/client';
import { getEnv } from '../lib/env.js';
import { DEFAULT_ALLOWED_ACTIONS, SEED_BRANDS, SEED_SHIPMENTS } from '../lib/store/seed-data.js';

getEnv();
const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Dellivery AI database (idempotent)...');

  const roles = [
    { name: 'ADMIN' as const, description: 'Full platform administration', permissions: ['*'] },
    { name: 'OPS_MANAGER' as const, description: 'Operations & brand configuration', permissions: ['shipments:*', 'conversations:*', 'brands:write', 'escalations:*', 'evaluation:run'] },
    { name: 'AGENT_OPERATOR' as const, description: 'Human takeover & escalation handling', permissions: ['shipments:read', 'conversations:write', 'escalations:write'] },
    { name: 'VIEWER' as const, description: 'Read-only operations dashboard', permissions: ['*:read'] },
  ];

  for (const r of roles) {
    await prisma.role.upsert({
      where: { name: r.name },
      create: r,
      update: { description: r.description, permissions: r.permissions },
    });
  }

  const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'ADMIN' } });
  await prisma.user.upsert({
    where: { email: 'ops@dellivery.local' },
    create: {
      email: 'ops@dellivery.local',
      name: 'Operations Lead',
      roleId: adminRole.id,
    },
    update: {},
  });

  const brandMap = new Map<string, string>();
  for (const b of SEED_BRANDS) {
    const brand = await prisma.brand.upsert({
      where: { slug: b.slug },
      create: {
        name: b.name,
        slug: b.slug,
        configuration: {
          create: {
            allowedLanguages: b.config.allowedLanguages ?? ['EN', 'HI', 'HINGLISH', 'TA'],
            communicationTone: b.config.communicationTone ?? 'EMPATHETIC_PROFESSIONAL',
            allowedActions: b.config.allowedActions ?? DEFAULT_ALLOWED_ACTIONS,
            maxReminders: b.config.maxReminders ?? 1,
            reminderDelayMinutes: b.config.reminderDelayMinutes ?? 180,
            escalationThreshold: b.config.escalationThreshold ?? 2,
            allowPrepaidOffer: b.config.allowPrepaidOffer ?? false,
            tmsSupportsPrepaid: b.config.tmsSupportsPrepaid ?? false,
            rtoCostEstimateInr: b.config.rtoCostEstimateInr ?? 175,
            customGreetingNote: b.config.customGreetingNote ?? null,
            updatedBy: 'seed',
          },
        },
      },
      update: {},
    });
    brandMap.set(b.slug, brand.id);
  }

  const now = Date.now();
  for (const s of SEED_SHIPMENTS) {
    const existing = await prisma.shipment.findUnique({ where: { awb: s.awb } });
    if (existing) continue;
    const brandId = brandMap.get(s.brandSlug) ?? [...brandMap.values()][0];
    const baseTime = new Date(now - s.daysAgo * 86400_000 - 3 * 3600_000);
    const resolved = s.recoveryOutcome === 'REATTEMPT_SCHEDULED' || s.recoveryOutcome === 'ADDRESS_UPDATED' || s.recoveryOutcome === 'RTO_CONFIRMED';

    const shipment = await prisma.shipment.create({
      data: {
        awb: s.awb,
        brandId,
        dataSource: s.dataSource,
        customerNameMasked: s.customerNameMasked,
        orderAmountInr: s.orderAmountInr,
        paymentMode: 'COD',
        attemptCount: s.attemptCount,
        ndrReason: s.ndrReason,
        language: s.language,
        status: s.status,
        recoveryOutcome: s.recoveryOutcome,
        originalAddress: { city: s.city, state: s.state, pincode: s.pincode },
        serviceability: 'UNVERIFIED',
        optedOut: s.status === 'OPTED_OUT',
        resolvedAt: resolved ? new Date(baseTime.getTime() + 20 * 60_000) : null,
        createdAt: baseTime,
      },
    });

    await prisma.nDRRecord.create({
      data: {
        externalNdrId: `EXT-${s.awb}-A${s.attemptCount}`,
        shipmentId: shipment.id,
        dataSource: s.dataSource,
        reason: s.ndrReason,
        rawReasonText: s.ndrReason,
        attemptNumber: s.attemptCount,
        failedAt: new Date(baseTime.getTime() - 3600_000),
        courierRemark: 'Seeded demo NDR record',
      },
    });

    const conv = await prisma.conversation.create({
      data: {
        shipmentId: shipment.id,
        dataSource: s.dataSource,
        language: s.language,
        status: s.status === 'ESCALATED' ? 'ESCALATED' : s.status === 'OPTED_OUT' ? 'OPTED_OUT' : s.status === 'PENDING_CONFIRMATION' ? 'AWAITING_CONFIRMATION' : s.status === 'CONTACTING' ? 'AWAITING_CUSTOMER' : 'RESOLVED',
        optedOut: s.status === 'OPTED_OUT',
        extractedStateJson: { ndrReason: s.ndrReason },
      },
    });

    for (const m of s.conversation) {
      await prisma.conversationMessage.create({
        data: {
          conversationId: conv.id,
          sender: m.sender,
          text: m.text,
          maskedText: m.text,
          language: s.language,
          createdAt: new Date(baseTime.getTime() + m.minsOffset * 60_000),
        },
      });
    }

    await prisma.shipmentTimelineEvent.create({
      data: {
        shipmentId: shipment.id,
        eventType: resolved ? 'OUTCOME_RECORDED' : 'CONTACT_INITIATED',
        actor: 'seed',
        status: resolved ? 'SUCCESS' : 'INFO',
        summary: s.timelineSummary,
      },
    });

    if (s.status === 'ESCALATED') {
      await prisma.humanAssignment.create({
        data: {
          shipmentId: shipment.id,
          conversationId: conv.id,
          reason: 'Customer reports order was not placed by them or household members.',
          priority: 'HIGH',
          status: 'OPEN',
        },
      });
    }
  }

  console.log('Seed completed.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
