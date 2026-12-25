import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { humanizeEnum } from '../lib/api';

const PIE_COLORS = ['#10b981', '#0ea5e9', '#f59e0b', '#ef4444', '#64748b', '#8b5cf6'];

interface DashboardChartsProps {
  section: 'trends' | 'outcomes' | 'reasons' | 'languages';
  dailyTrends?: Array<{ date: string; total: number; recovered: number; rto: number; escalated: number }>;
  outcomeBreakdown?: Array<{ outcome: string; count: number }>;
  reasonDistribution?: Array<{ reason: string; total: number; recovered: number; recoveryRate: number }>;
  languageDistribution?: Array<{ language: string; total: number; recovered: number; responseRate: number }>;
}

export default function DashboardCharts({
  section,
  dailyTrends = [],
  outcomeBreakdown = [],
  reasonDistribution = [],
  languageDistribution = [],
}: DashboardChartsProps) {
  const pieData = useMemo(
    () => outcomeBreakdown.map((o) => ({ name: humanizeEnum(o.outcome), value: o.count, key: o.outcome })),
    [outcomeBreakdown]
  );

  const reasonData = useMemo(
    () => reasonDistribution.map((r) => ({ ...r, label: humanizeEnum(r.reason).slice(0, 14) })),
    [reasonDistribution]
  );

  if (section === 'trends') {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={dailyTrends}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
          <Tooltip />
          <Legend />
          <Line type="monotone" dataKey="total" name="Total NDRs" stroke="#1f3a6d" strokeWidth={2} isAnimationActive={false} />
          <Line type="monotone" dataKey="recovered" name="Recovered" stroke="#10b981" strokeWidth={2} isAnimationActive={false} />
          <Line type="monotone" dataKey="rto" name="RTO" stroke="#64748b" strokeWidth={2} isAnimationActive={false} />
          <Line type="monotone" dataKey="escalated" name="Escalated" stroke="#ef4444" strokeWidth={2} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (section === 'outcomes') {
    if (pieData.length === 0) {
      return <div className="h-full flex items-center justify-center text-xs text-slate-500">No records in selected source.</div>;
    }
    return (
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="48%"
            innerRadius={48}
            outerRadius={78}
            paddingAngle={2}
            isAnimationActive={false}
          >
            {pieData.map((o, i) => (
              <Cell key={o.key} fill={PIE_COLORS[i % PIE_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    );
  }

  if (section === 'reasons') {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={reasonData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
          <Tooltip />
          <Legend />
          <Bar dataKey="total" name="Total" fill="#1f3a6d" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="recovered" name="Recovered" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={languageDistribution}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="language" tick={{ fontSize: 12, fill: '#64748b' }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
        <Tooltip />
        <Legend />
        <Bar dataKey="total" name="Shipments" fill="#0ea5e9" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        <Bar dataKey="recovered" name="Recovered" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
