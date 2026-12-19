import BenchmarkClient from "./benchmark-client";

export const dynamic = "force-dynamic";

function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const d = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return raw;
}

export default function BenchmarkPage() {
  const rawNumber = (process.env.LINQ_PHONE_NUMBER ?? "").replace(/[^\d+]/g, "");
  const displayNumber = rawNumber ? formatPhone(rawNumber) : "";
  return <BenchmarkClient phoneNumber={rawNumber} displayPhone={displayNumber} />;
}
