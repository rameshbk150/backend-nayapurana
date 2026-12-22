export function toPaise(amount) {
  return BigInt(amount.replace(".", ""));
}

export function formatAmount(paise) {
  const digits = paise.toString().padStart(3, "0");
  return digits.slice(0, -2) + "." + digits.slice(-2);
}

// The existing order totals and item subtotals use DECIMAL(12,2).
export const maximumOrderPaise = 999999999999n;
