export const numberFormatter = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 15 });

export function sourceValue(value: string | number | null) {
  if (value == null || value === "") return "—";
  return typeof value === "number" ? numberFormatter.format(value) : value;
}
