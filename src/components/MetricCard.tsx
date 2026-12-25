import { memo } from 'react';
import type { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  tone?: 'default' | 'green' | 'amber' | 'red' | 'blue';
}

const TONE_MAP = {
  default: 'bg-slate-100 text-slate-700',
  green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  red: 'bg-rose-50 text-rose-700',
  blue: 'bg-sky-50 text-sky-700',
};

export const MetricCard = memo(function MetricCard({ title, value, subtitle, icon: Icon, tone = 'default' }: MetricCardProps) {
  return (
    <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{title}</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{value}</p>
        </div>
        <div className={`p-2.5 rounded-lg shrink-0 ${TONE_MAP[tone]}`}>
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
      </div>
      {subtitle && <p className="mt-2.5 text-xs text-slate-500">{subtitle}</p>}
    </div>
  );
});
