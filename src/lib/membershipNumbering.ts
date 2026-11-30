/**
 * Transaction-scoped Postgres primitives for membership sales/renewals:
 * - `lockMembershipMobile` serializes the "one active membership per mobile"
 *   check so two simultaneous sales for the same mobile can't both pass.
 * - `resolveNextMembershipInvoiceNumber` generates the MEM- series via an
 *   atomic upsert-increment on the per-tenant `MembershipInvoiceCounter` row
 *   (Postgres's `INSERT ... ON CONFLICT DO UPDATE` takes a row lock, so two
 *   concurrent sales can never read the same "current" number).
 * - `resolveNextMembershipCode` generates the MBR- series (once per new
 *   Membership, far less often than invoice numbers) using the same
 *   advisory-lock + max-scan technique as `src/lib/invoiceNumberSequence.ts`.
 */

import type { Prisma } from "@/generated/prisma/client";

const SEQUENCE_WIDTH = 4;

function pad(sequence: number): string {
  return String(sequence).padStart(SEQUENCE_WIDTH, "0");
}

/** Takes a transaction-scoped advisory lock keyed to this tenant+mobile pair. */
export async function lockMembershipMobile(
  tx: Prisma.TransactionClient,
  tenantId: string,
  mobile: string,
): Promise<void> {
  const lockKey = `membership-mobile:${tenantId}:${mobile}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)`;
}

export async function resolveNextMembershipInvoiceNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<string> {
  const counter = await tx.membershipInvoiceCounter.upsert({
    where: { tenantId },
    create: { tenantId, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });

  return `MEM-${pad(counter.lastNumber)}`;
}

const MEMBERSHIP_CODE_PREFIX = "MBR-";
const membershipCodePattern = /^MBR-(\d+)$/;

export async function resolveNextMembershipCode(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const lockKey = `membership-code:${tenantId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)`;

  const existing = await tx.membership.findMany({
    where: { tenantId, membershipCode: { startsWith: MEMBERSHIP_CODE_PREFIX } },
    select: { membershipCode: true },
  });

  let maxSequence = 0;
  for (const { membershipCode } of existing) {
    const match = membershipCodePattern.exec(membershipCode);
    const value = match ? Number(match[1]) : NaN;
    if (Number.isFinite(value) && value > maxSequence) {
      maxSequence = value;
    }
  }

  return `${MEMBERSHIP_CODE_PREFIX}${pad(maxSequence + 1)}`;
}
