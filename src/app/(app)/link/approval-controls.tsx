"use client";

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="mt-5">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-semibold text-app-gray-700">{label}</p>
        {hint ? <p className="text-right text-[12px] text-app-gray-500">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function CheckRow({
  checked,
  locked = false,
  onToggle,
  title,
  tag,
  description,
  numericDescription = false,
}: {
  checked: boolean;
  locked?: boolean;
  onToggle: () => void;
  title: string;
  tag?: string;
  description: string;
  numericDescription?: boolean;
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-xl bg-app-gray-50 px-3.5 py-3 ${locked ? "cursor-default" : "cursor-pointer"}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={locked}
        onChange={onToggle}
        className="mt-0.5 size-[18px] shrink-0 accent-app-blue"
      />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[14px] font-semibold text-app-gray-900">
          {title}
          {tag ? (
            <span className="rounded-md bg-app-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-app-gray-500">
              {tag}
            </span>
          ) : null}
        </span>
        <span className={`block text-[12px] break-all text-app-gray-500 ${numericDescription ? "numeric" : "break-keep"}`}>
          {description}
        </span>
      </span>
    </label>
  );
}
