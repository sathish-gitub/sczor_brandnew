"use client";

import { Info } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { ItemMultiSelect, type ItemMultiSelectOption } from "@/components/memberships/ItemMultiSelect";
import { MembershipCardPreview } from "@/components/memberships/MembershipCardPreview";
import { PageHeader } from "@/components/ui/PageHeader";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useToast } from "@/components/ui/Toast";
import { MEMBERSHIP_CARD_THEMES, DEFAULT_MEMBERSHIP_CARD_THEME } from "@/lib/membershipCardThemes";
import {
  MEMBERSHIP_DURATION_VALUES,
  MEMBERSHIP_DURATION_INFO,
  MEMBERSHIP_ITEM_MODE_VALUES,
  MEMBERSHIP_ITEM_MODE_INFO,
  type MembershipDuration,
  type MembershipItemMode,
  type MembershipDiscountMode,
} from "@/lib/memberships";

type ItemRowState = { itemMode: MembershipItemMode; value: string };

type ServiceApiItem = { id: string; name: string; category: string; price: number; status: "ACTIVE" | "INACTIVE" };
type ProductApiItem = {
  id: string;
  name: string;
  status: "ACTIVE" | "INACTIVE";
  sellingPrice: number | null;
  costPrice: number;
  category: { id: string; name: string } | null;
};

type PlanApiResponse = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  discountMode: MembershipDiscountMode;
  percentOff: number | null;
  appliesToServices: boolean;
  appliesToProducts: boolean;
  allServices: boolean;
  allProducts: boolean;
  minPurchaseEnabled: boolean;
  minPurchaseAmount: number | null;
  cardTheme: string;
  prices: Array<{ duration: MembershipDuration; price: number }>;
  items: Array<{ serviceId: string | null; productId: string | null; itemMode: MembershipItemMode; value: number }>;
};

function rowKey(type: "service" | "product", id: string) {
  return `${type}:${id}`;
}

type MembershipPlanFormProps = {
  mode: "create" | "edit";
  planId?: string;
};

export function MembershipPlanForm({ mode, planId }: MembershipPlanFormProps) {
  const router = useRouter();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(mode === "edit");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [serviceOptions, setServiceOptions] = useState<ItemMultiSelectOption[]>([]);
  const [productOptions, setProductOptions] = useState<ItemMultiSelectOption[]>([]);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [duration, setDuration] = useState<MembershipDuration>("THREE_MONTHS");
  const [price, setPrice] = useState("");

  const [appliesToServices, setAppliesToServices] = useState(true);
  const [appliesToProducts, setAppliesToProducts] = useState(false);
  const [serviceMode, setServiceMode] = useState<"all" | "selected">("all");
  const [productMode, setProductMode] = useState<"all" | "selected">("all");
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);

  const [discountMode, setDiscountMode] = useState<MembershipDiscountMode>("PERCENT_ALL");
  const [percentOff, setPercentOff] = useState("");
  const [itemValues, setItemValues] = useState<Record<string, ItemRowState>>({});

  const [minPurchaseEnabled, setMinPurchaseEnabled] = useState(false);
  const [minPurchaseAmount, setMinPurchaseAmount] = useState("");

  const [cardTheme, setCardTheme] = useState<string>(DEFAULT_MEMBERSHIP_CARD_THEME);

  useEffect(() => {
    let active = true;

    async function loadOptions() {
      const [servicesRes, productsRes] = await Promise.all([
        fetch("/api/services", { cache: "no-store" }),
        fetch("/api/inventory/products?status=ACTIVE", { cache: "no-store" }),
      ]);

      const servicesPayload = (await servicesRes.json().catch(() => null)) as { items?: ServiceApiItem[] } | null;
      const productsPayload = (await productsRes.json().catch(() => null)) as { items?: ProductApiItem[] } | null;

      if (!active) return;

      setServiceOptions(
        (servicesPayload?.items ?? [])
          .filter((service) => service.status === "ACTIVE")
          .map((service) => ({ id: service.id, name: service.name, group: service.category, price: service.price })),
      );

      setProductOptions(
        (productsPayload?.items ?? []).map((product) => ({
          id: product.id,
          name: product.name,
          group: product.category?.name ?? "Uncategorized",
          price: product.sellingPrice ?? product.costPrice,
        })),
      );
    }

    loadOptions();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== "edit" || !planId) {
      return;
    }

    let active = true;

    async function loadPlan() {
      setLoading(true);
      const response = await fetch(`/api/memberships/plans/${planId}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { plan?: PlanApiResponse; error?: string } | null;

      if (!active) return;

      if (!response.ok || !payload?.plan) {
        showToast({ variant: "error", title: "Unable to load plan", message: payload?.error });
        setLoading(false);
        return;
      }

      const plan = payload.plan;
      setName(plan.name);
      setDescription(plan.description ?? "");
      setIsActive(plan.isActive);

      if (plan.prices.length > 0) {
        setDuration(plan.prices[0].duration);
        setPrice(String(plan.prices[0].price));
      }

      setAppliesToServices(plan.appliesToServices);
      setAppliesToProducts(plan.appliesToProducts);
      setServiceMode(plan.allServices ? "all" : "selected");
      setProductMode(plan.allProducts ? "all" : "selected");

      const serviceIds = plan.items.filter((item) => item.serviceId).map((item) => item.serviceId as string);
      const productIds = plan.items.filter((item) => item.productId).map((item) => item.productId as string);
      setSelectedServiceIds(serviceIds);
      setSelectedProductIds(productIds);

      setDiscountMode(plan.discountMode);
      setPercentOff(plan.percentOff !== null ? String(plan.percentOff) : "");

      if (plan.discountMode === "PER_ITEM") {
        const values: Record<string, ItemRowState> = {};
        for (const item of plan.items) {
          const key = item.serviceId ? rowKey("service", item.serviceId) : rowKey("product", item.productId as string);
          values[key] = { itemMode: item.itemMode, value: String(item.value) };
        }
        setItemValues(values);
      }

      setMinPurchaseEnabled(plan.minPurchaseEnabled);
      setMinPurchaseAmount(plan.minPurchaseAmount !== null ? String(plan.minPurchaseAmount) : "");
      setCardTheme(plan.cardTheme);
      setLoading(false);
    }

    loadPlan();

    return () => {
      active = false;
    };
  }, [mode, planId, showToast]);

  const scopedServiceOptions = useMemo(
    () => (serviceMode === "all" ? serviceOptions : serviceOptions.filter((option) => selectedServiceIds.includes(option.id))),
    [serviceMode, serviceOptions, selectedServiceIds],
  );

  const scopedProductOptions = useMemo(
    () => (productMode === "all" ? productOptions : productOptions.filter((option) => selectedProductIds.includes(option.id))),
    [productMode, productOptions, selectedProductIds],
  );

  const perItemRows = useMemo(() => {
    const rows: Array<{ key: string; type: "service" | "product"; id: string; name: string; group: string; price: number }> = [];

    if (appliesToServices) {
      for (const option of scopedServiceOptions) {
        rows.push({ key: rowKey("service", option.id), type: "service", id: option.id, name: option.name, group: option.group, price: option.price });
      }
    }

    if (appliesToProducts) {
      for (const option of scopedProductOptions) {
        rows.push({ key: rowKey("product", option.id), type: "product", id: option.id, name: option.name, group: option.group, price: option.price });
      }
    }

    return rows;
  }, [appliesToServices, appliesToProducts, scopedServiceOptions, scopedProductOptions]);

  function updateItemRow(key: string, patch: Partial<ItemRowState>) {
    setItemValues((current) => ({
      ...current,
      [key]: { itemMode: current[key]?.itemMode ?? "PERCENT", value: current[key]?.value ?? "", ...patch },
    }));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!appliesToServices && !appliesToProducts) {
      setError("Select Services, Products, or both.");
      return;
    }

    const items =
      discountMode === "PER_ITEM"
        ? perItemRows
            .filter((row) => itemValues[row.key]?.value.trim())
            .map((row) => ({
              serviceId: row.type === "service" ? row.id : undefined,
              productId: row.type === "product" ? row.id : undefined,
              itemMode: itemValues[row.key].itemMode,
              value: Number(itemValues[row.key].value),
            }))
        : [];

    const payload = {
      name,
      description,
      isActive,
      duration,
      price: Number(price),
      appliesToServices,
      appliesToProducts,
      allServices: serviceMode === "all",
      allProducts: productMode === "all",
      selectedServiceIds: appliesToServices && serviceMode === "selected" ? selectedServiceIds : [],
      selectedProductIds: appliesToProducts && productMode === "selected" ? selectedProductIds : [],
      discountMode,
      percentOff: discountMode === "PERCENT_ALL" ? Number(percentOff) : undefined,
      items,
      minPurchaseEnabled,
      minPurchaseAmount: minPurchaseEnabled ? Number(minPurchaseAmount) : undefined,
      cardTheme,
    };

    setSubmitting(true);

    const url = mode === "create" ? "/api/memberships/plans" : `/api/memberships/plans/${planId}`;
    const response = await fetch(url, {
      method: mode === "create" ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const responsePayload = (await response.json().catch(() => null)) as { error?: string } | null;

    if (!response.ok) {
      setError(responsePayload?.error ?? "Unable to save membership plan.");
      setSubmitting(false);
      return;
    }

    showToast({ variant: "success", title: mode === "create" ? "Plan created" : "Plan updated" });
    router.push("/memberships/plans");
    router.refresh();
  }

  if (loading) {
    return <div className="h-96 animate-pulse rounded-xl border border-[var(--border)] bg-white" />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={mode === "create" ? "Create Membership Plan" : "Edit Membership Plan"}
        breadcrumb={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Memberships", href: "/memberships/plans" },
          { label: mode === "create" ? "New Plan" : "Edit Plan" },
        ]}
      />

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

      {mode === "edit" ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          Changes here apply to future sales only. Memberships already sold keep the terms they were sold with.
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-5">
        <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-5">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">Basic Details</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-[var(--foreground)]">Name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={60}
                required
                placeholder="Gold Membership"
                className="h-10 w-full rounded-xl border border-[var(--border)] px-3 outline-none focus:border-[var(--accent)]"
              />
            </label>

            <div className="flex items-end justify-between gap-3">
              <span className="text-sm font-medium text-[var(--foreground)]">Active</span>
              <ToggleSwitch checked={isActive} onChange={() => setIsActive((value) => !value)} label="Toggle plan active" />
            </div>
          </div>

          <label className="space-y-1 text-sm">
            <span className="font-medium text-[var(--foreground)]">Description (optional)</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={300}
              rows={2}
              className="w-full rounded-xl border border-[var(--border)] px-3 py-2 outline-none focus:border-[var(--accent)]"
            />
          </label>
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-white p-5">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">Duration & Price</h2>
          <div className="space-y-3">
            {MEMBERSHIP_DURATION_VALUES.map((durationOption) => {
              const info = MEMBERSHIP_DURATION_INFO[durationOption];
              return (
                <label key={durationOption} className="flex items-center gap-3 rounded-xl border border-[var(--border)] px-3 py-2 cursor-pointer hover:bg-slate-50">
                  <input
                    type="radio"
                    name="duration"
                    value={durationOption}
                    checked={duration === durationOption}
                    onChange={() => setDuration(durationOption)}
                    className="h-4 w-4"
                  />
                  <span className="flex items-center gap-2 text-sm font-medium text-[var(--foreground)]">
                    {info.label}
                    {info.helpText ? (
                      <span title={info.helpText}>
                        <Info className="h-3.5 w-3.5 text-slate-400" />
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-slate-500">To offer the same plan for another duration, create a separate plan.</p>

          <div className="mt-4 space-y-1">
            <label htmlFor="price" className="text-sm font-medium text-[var(--foreground)]">
              Price (before 5% GST)
            </label>
            <input
              id="price"
              type="number"
              min="0.01"
              step="0.01"
              placeholder="0.00"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
            />
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-5">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">Applicability</h2>

          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border)] p-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                <input type="checkbox" checked={appliesToServices} onChange={(event) => setAppliesToServices(event.target.checked)} className="h-4 w-4" />
                Services
              </label>
              {appliesToServices ? (
                <div className="mt-3 space-y-3 pl-6">
                  <div className="flex gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="radio" checked={serviceMode === "all"} onChange={() => setServiceMode("all")} />
                      All services
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" checked={serviceMode === "selected"} onChange={() => setServiceMode("selected")} />
                      Selected services
                    </label>
                  </div>
                  {serviceMode === "selected" ? (
                    <ItemMultiSelect options={serviceOptions} selectedIds={selectedServiceIds} onChange={setSelectedServiceIds} emptyMessage="No active services found." />
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-[var(--border)] p-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                <input type="checkbox" checked={appliesToProducts} onChange={(event) => setAppliesToProducts(event.target.checked)} className="h-4 w-4" />
                Products
              </label>
              {appliesToProducts ? (
                <div className="mt-3 space-y-3 pl-6">
                  <div className="flex gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="radio" checked={productMode === "all"} onChange={() => setProductMode("all")} />
                      All products
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" checked={productMode === "selected"} onChange={() => setProductMode("selected")} />
                      Selected products
                    </label>
                  </div>
                  {productMode === "selected" ? (
                    <ItemMultiSelect options={productOptions} selectedIds={selectedProductIds} onChange={setSelectedProductIds} emptyMessage="No active products found." />
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-5">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">Discount Mode</h2>

          <div className="space-y-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" className="mt-1" checked={discountMode === "PERCENT_ALL"} onChange={() => setDiscountMode("PERCENT_ALL")} />
              <span>
                <span className="block font-medium text-[var(--foreground)]">Percentage on all selected items</span>
                {discountMode === "PERCENT_ALL" ? (
                  <input
                    type="number"
                    min="0.01"
                    max="100"
                    step="0.01"
                    value={percentOff}
                    onChange={(event) => setPercentOff(event.target.value)}
                    placeholder="e.g. 10"
                    className="mt-2 h-9 w-32 rounded-lg border border-[var(--border)] px-3 text-sm"
                  />
                ) : null}
              </span>
            </label>

            <label className="flex items-start gap-2 text-sm">
              <input type="radio" className="mt-1" checked={discountMode === "PER_ITEM"} onChange={() => setDiscountMode("PER_ITEM")} />
              <span className="block font-medium text-[var(--foreground)]">Set per item</span>
            </label>

            {discountMode === "PER_ITEM" ? (
              <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="min-w-[520px] w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-[0.08em] text-[var(--muted)]">
                    <tr>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2">Normal Price</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perItemRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-sm text-slate-400">
                          Select services/products above to configure per-item pricing.
                        </td>
                      </tr>
                    ) : (
                      perItemRows.map((row) => {
                        const rowState = itemValues[row.key];
                        return (
                          <tr key={row.key} className="border-t border-[var(--border)]">
                            <td className="px-3 py-2">
                              <p className="font-medium text-[var(--foreground)]">{row.name}</p>
                              <p className="text-xs text-[var(--muted)]">{row.group}</p>
                            </td>
                            <td className="px-3 py-2 text-[var(--muted)]">₹{row.price}</td>
                            <td className="px-3 py-2">
                              <select
                                value={rowState?.itemMode ?? "PERCENT"}
                                onChange={(event) => updateItemRow(row.key, { itemMode: event.target.value as MembershipItemMode })}
                                className="h-9 rounded-lg border border-[var(--border)] px-2 text-sm"
                              >
                                {MEMBERSHIP_ITEM_MODE_VALUES.map((value) => (
                                  <option key={value} value={value}>
                                    {MEMBERSHIP_ITEM_MODE_INFO[value].label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                placeholder="Blank = no benefit"
                                value={rowState?.value ?? ""}
                                onChange={(event) => updateItemRow(row.key, { value: event.target.value })}
                                className="h-9 w-36 rounded-lg border border-[var(--border)] px-2 text-sm"
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-white p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--foreground)]">Require a minimum bill</h2>
              <p className="mt-1 text-xs text-[var(--muted)]">Checked against the bill subtotal at normal prices.</p>
            </div>
            <ToggleSwitch checked={minPurchaseEnabled} onChange={() => setMinPurchaseEnabled((value) => !value)} label="Toggle minimum bill requirement" />
          </div>
          {minPurchaseEnabled ? (
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={minPurchaseAmount}
              onChange={(event) => setMinPurchaseAmount(event.target.value)}
              placeholder="Minimum bill amount"
              className="h-10 w-48 rounded-xl border border-[var(--border)] px-3"
            />
          ) : null}
        </section>

        <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-5">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">Digital Card Design</h2>
          <div className="flex flex-wrap gap-3">
            {MEMBERSHIP_CARD_THEMES.map((theme) => (
              <button
                key={theme.key}
                type="button"
                onClick={() => setCardTheme(theme.key)}
                className={`h-16 w-28 rounded-xl border-2 text-xs font-semibold ${theme.textClassName} ${
                  cardTheme === theme.key ? "border-[var(--primary)]" : "border-transparent"
                }`}
                style={{ background: theme.gradient }}
              >
                {theme.label}
              </button>
            ))}
          </div>

          <MembershipCardPreview planName={name} cardTheme={cardTheme} duration={duration} />
        </section>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent)] disabled:opacity-50"
          >
            {submitting ? "Saving..." : mode === "create" ? "Create Plan" : "Save Changes"}
          </button>
          <Link
            href="/memberships/plans"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-slate-700"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
