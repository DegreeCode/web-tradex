export function TradingResultRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-[13px] text-app-gray-500">{label}</span>
      <span className="numeric min-w-0 break-all text-right text-[13px] font-semibold text-app-gray-900">{value}</span>
    </div>
  );
}
