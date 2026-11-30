import { Trash2 } from "lucide-react";

import type { MembershipBillingLineResult } from "@/lib/membershipBilling";
import { formatPackSize } from "@/lib/productUnits";

export type POSServiceCartItem = {
  type: "SERVICE";
  // Unique per cart line (not per service) so the same service can appear as
  // several independent lines - each with its own staff assignment - instead
  // of merging into one line with an increased quantity.
  lineId: string;
  serviceId: string;
  name: string;
  price: number;
  duration: number;
  quantity: number;
  staffId: string;
  staffName: string;
};

export type POSProductCartItem = {
  type: "PRODUCT";
  productId: string;
  name: string;
  price: number;
  unit: string;
  packSize: number | null;
  quantity: number;
  maxStock: number;
};

export type POSCartItem = POSServiceCartItem | POSProductCartItem;

export type POSStaffOption = {
  id: string;
  name: string;
};

export function cartItemKey(item: POSCartItem) {
  return item.type === "SERVICE" ? `SERVICE:${item.lineId}` : `PRODUCT:${item.productId}`;
}

type POSCartProps = {
  items: POSCartItem[];
  staffOptions: POSStaffOption[];
  onIncrease: (key: string) => void;
  onDecrease: (key: string) => void;
  onRemove: (key: string) => void;
  onStaffChange: (key: string, staffId: string) => void;
  missingStaffKeys?: Set<string>;
  /** Keyed by `cartItemKey(item)`. Optional preview-only member pricing - absent/empty when memberships are disabled or no membership applies. */
  membershipLines?: Map<string, MembershipBillingLineResult>;
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function POSCart({
  items,
  staffOptions,
  onIncrease,
  onDecrease,
  onRemove,
  onStaffChange,
  missingStaffKeys,
  membershipLines,
}: POSCartProps) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-white p-4">
      <h2 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Cart</h2>

      {items.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--muted)]">No items in cart yet.</p>
      ) : (
        <div className="mt-3 space-y-2">
          {items.map((item) => {
            const key = cartItemKey(item);
            const isMissingStaff = item.type === "SERVICE" && (missingStaffKeys?.has(key) ?? false);
            const membershipLine = membershipLines?.get(key);
            const isMember = membershipLine?.applied ?? false;

            return (
              <div
                key={key}
                className={`rounded-lg border p-3 ${isMissingStaff ? "border-red-300 bg-red-50" : "border-[var(--border)]"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--foreground)]">{item.name}</p>
                    <p className="text-xs text-[var(--muted)]">
                      {item.type === "SERVICE"
                        ? `${item.duration} min`
                        : `Product${formatPackSize(item.unit, item.packSize) ? ` • ${formatPackSize(item.unit, item.packSize)}` : ` • ${item.unit}`}`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemove(key)}
                    title="Remove item"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-red-200 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {item.type === "SERVICE" ? (
                  <div className="mt-3">
                    <label className="text-xs font-medium text-[var(--muted)]">Service by</label>
                    <select
                      value={item.staffId}
                      onChange={(event) => onStaffChange(key, event.target.value)}
                      className={`mt-1 h-9 w-full rounded-md border bg-white px-2 text-sm ${isMissingStaff ? "border-red-400" : "border-[var(--border)]"}`}
                    >
                      <option value="">Select staff</option>
                      {staffOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.name}
                        </option>
                      ))}
                    </select>
                    {isMissingStaff ? (
                      <p className="mt-1 text-xs font-medium text-red-600">Staff member required for this line.</p>
                    ) : null}
                  </div>
                ) : null}

                <div className="mt-3 flex items-center justify-between">
                  {item.type === "SERVICE" ? (
                    // Services are always a quantity of 1 - duplicates are added as
                    // separate lines instead - so the +/- stepper is hidden here.
                    <span className="inline-flex h-8 items-center rounded-md border border-[var(--border)] px-3 text-xs font-semibold text-slate-600">
                      Qty 1
                    </span>
                  ) : (
                    <div className="inline-flex items-center overflow-hidden rounded-md border border-[var(--border)]">
                      <button
                        type="button"
                        onClick={() => onDecrease(key)}
                        className="h-8 w-8 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        -
                      </button>
                      <span className="inline-flex h-8 min-w-8 items-center justify-center border-x border-[var(--border)] px-2 text-xs font-semibold text-slate-800">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onIncrease(key)}
                        disabled={item.quantity >= item.maxStock}
                        className="h-8 w-8 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                  )}

                  <p className="text-sm font-semibold text-[var(--foreground)]">
                    {isMember ? (
                      <span className="flex items-center gap-1.5">
                        <span className="text-xs font-normal text-[var(--muted)] line-through">
                          {formatCurrency(item.price * item.quantity)}
                        </span>
                        <span className="text-violet-700">{formatCurrency(membershipLine!.memberAmount)}</span>
                      </span>
                    ) : (
                      formatCurrency(item.price * item.quantity)
                    )}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
