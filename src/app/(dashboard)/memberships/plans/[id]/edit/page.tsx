"use client";

import { useParams } from "next/navigation";

import { MembershipPlanForm } from "@/components/memberships/MembershipPlanForm";

export default function EditMembershipPlanPage() {
  const params = useParams<{ id: string }>();

  return <MembershipPlanForm mode="edit" planId={params.id} />;
}
