import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { WalletCards } from "lucide-react";
import type { ReactNode } from "react";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { EmptyState } from "@/components/ui/EmptyState";

export default async function MembershipsLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session?.user.tenantId) {
    redirect("/login");
  }

  const settings = await prisma.salonSettings.findUnique({
    where: { tenantId: session.user.tenantId },
    select: { membershipsEnabled: true },
  });

  if (!settings?.membershipsEnabled) {
    return (
      <EmptyState
        icon={<WalletCards className="h-6 w-6" />}
        title="Memberships are turned off"
        description="Ask the salon owner to turn on Memberships from Settings to create plans and sell memberships."
        action={
          session.user.role === "OWNER" ? (
            <Link
              href="/settings/memberships"
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent)]"
            >
              Go to Membership Settings
            </Link>
          ) : undefined
        }
      />
    );
  }

  return <>{children}</>;
}
