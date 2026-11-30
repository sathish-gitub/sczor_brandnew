"use client";

import { useEffect, useState } from "react";

import { PageHeader } from "@/components/ui/PageHeader";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useToast } from "@/components/ui/Toast";

type MembershipsSettingsForm = {
  membershipsEnabled: boolean;
};

const defaults: MembershipsSettingsForm = {
  membershipsEnabled: false,
};

export default function MembershipsSettingsPage() {
  const { showToast } = useToast();
  const [form, setForm] = useState<MembershipsSettingsForm>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;

    async function load() {
      const response = await fetch("/api/settings", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | { memberships?: MembershipsSettingsForm; error?: string }
        | null;

      if (!active) {
        return;
      }

      if (!response.ok || !payload?.memberships) {
        showToast({ variant: "error", title: "Unable to load membership settings", message: payload?.error });
        setLoading(false);
        return;
      }

      setForm(payload.memberships);
      setLoading(false);
    }

    load();

    return () => {
      active = false;
    };
  }, [showToast]);

  async function onToggle() {
    const next = { membershipsEnabled: !form.membershipsEnabled };
    setForm(next);
    setSaving(true);

    const response = await fetch("/api/settings/memberships", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });

    const payload = (await response.json().catch(() => null)) as { error?: string } | null;

    if (!response.ok) {
      setForm((current) => ({ ...current, membershipsEnabled: !next.membershipsEnabled }));
      showToast({ variant: "error", title: "Save failed", message: payload?.error ?? "Unable to update membership settings." });
      setSaving(false);
      return;
    }

    showToast({ variant: "success", title: next.membershipsEnabled ? "Memberships enabled" : "Memberships disabled" });
    setSaving(false);
  }

  if (loading) {
    return <div className="h-40 animate-pulse rounded-xl border border-[var(--border)] bg-white" />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Memberships"
        breadcrumb={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Settings", href: "/settings" },
          { label: "Memberships" },
        ]}
      />

      <section className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[var(--foreground)]">Enable Memberships</p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Turns on the Memberships menu so you can create membership plans with discounted pricing for members.
            </p>
          </div>
          <ToggleSwitch
            checked={form.membershipsEnabled}
            onChange={onToggle}
            disabled={saving}
            label="Toggle Memberships"
          />
        </div>
      </section>
    </div>
  );
}
