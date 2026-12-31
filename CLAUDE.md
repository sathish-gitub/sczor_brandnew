# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Project

sczor is a multi-tenant salon management SaaS: Next.js 16 App Router, React 19, Prisma 7 + PostgreSQL, NextAuth, Tailwind 4. It is aimed at Indian salons (IST dates, GST, Razorpay).

## Commands

```bash
npm run dev          # dev server on :3000 (npm run start serves the build on :3002)
npm run build
npm run lint
npx tsc --noEmit     # typecheck
npm run db:push      # apply prisma/schema.prisma to the database
npx prisma generate  # regenerate the client after schema changes
npm run db:seed      # demo tenant: demo@sczor.com / demo123
```

Tests use the Node test runner through `tsx`. There is no run-all script; each suite has its own `test:*` script in `package.json`.

```bash
npx tsx --test src/lib/*.test.ts                              # all unit tests
npx tsx --test src/lib/time.test.ts                           # one file
npx tsx --test --test-name-pattern="<name>" src/lib/time.test.ts   # one test
```

`npm run test:export` is a script (`scripts/test-export-excel.ts`), not a `node:test` suite.

Environment variables: `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL` (see `.env.example`). The code also reads `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `NEXT_PUBLIC_APP_URL`.

## Architecture

### Prisma

- The client is generated into `src/generated/prisma` (committed; never edit by hand). Import from `@/generated/prisma/client` and use the shared `prisma` instance from `@/lib/prisma`, which uses the `pg` driver adapter.
- Schema changes have been applied with `db push`. `prisma/migrations` lags far behind the schema (no membership tables, for example), so do not treat it as the source of truth or run `migrate dev`/`migrate reset` without asking.

### Tenancy and authorization

Every salon is a `Tenant`, and tenant data carries `tenantId`. Nothing enforces isolation automatically, so each API route does it itself:

1. `getServerSession(authOptions)`, then take `tenantId` from the session, never from the request.
2. Check `session.user.role` (`OWNER` / `MANAGER` / `STAFF`) where the action is restricted.
3. For writes, call `checkWriteAccess(tenantId)` (`src/lib/enforceAccess.ts`); an expired trial or subscription is read-only. Some existing mutating routes omit this, so don't assume a neighbouring route is a complete template.
4. Scope every query by `tenantId`, including lookups by id (`findFirst({ where: { id, tenantId } })`).

Super admins are a separate `SuperAdmin` table with `tenantId: "super-admin"` in the session; `/api/super-admin/*` checks `session.user.isSuperAdmin`.

### Request gating

- `src/proxy.ts` (Next 16's replacement for middleware) redirects pages for login, email verification, Google sign-up onboarding, expired trial and super admin. It does not cover `/api/*`.
- A new protected page prefix must be added to both `protectedPrefixes` and `config.matcher`. `/invoice/[token]` is intentionally public.
- Auth is JWT-based (`src/lib/auth.ts`): credentials plus Google. New Google users have no tenant until `/complete-signup`.
- `src/app/(dashboard)/layout.tsx` loads the tenant and provides access level, salon details and feature flags to client components through `useAccess()` (`src/contexts/AccessContext.tsx`).

### Domain logic

Business rules live in `src/lib`; routes and components should reuse them.

- **Dates:** production runs in UTC, business dates are IST. Use `src/lib/time.ts`, not bare `Date` methods.
- **Trial and subscription:** `src/lib/subscription.ts` is the single source for days left and access level.
- **Numbering:** invoice numbers and membership codes are allocated inside a `$transaction` under a Postgres advisory lock (`invoiceNumberSequence.ts`, `membershipNumbering.ts`).
- **Memberships:** a per-salon switch (`SalonSettings.membershipsEnabled`); one active membership per mobile number; each `MembershipTerm` stores a snapshot of the plan and tax at time of sale. `memberships.ts` is safe to import from client code, `membershipsServer.ts` is server-only.
- **Invoices:** display the GST rate stored on each invoice, not the salon's current setting.
