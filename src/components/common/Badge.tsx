// Small pill-shaped badge for status labels or tags.
type BadgeProps = {
  children: React.ReactNode;
  tone?: "default" | "success" | "warning" | "danger";
};

const toneClasses: Record<NonNullable<BadgeProps["tone"]>, string> = {
  default: "bg-slate-200 text-slate-900 border border-slate-300",
  success: "bg-emerald-100 text-emerald-900 border border-emerald-400",
  warning: "bg-amber-100 text-amber-900 border border-amber-400",
  danger: "bg-rose-100 text-rose-900 border border-rose-400"
};

export function Badge({ children, tone = "default" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${toneClasses[tone]}`}
    >
      {children}
    </span>
  );
}

