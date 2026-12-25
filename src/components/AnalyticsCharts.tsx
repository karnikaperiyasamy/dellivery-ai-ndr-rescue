import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { humanizeEnum } from '../lib/api';

interface AnalyticsChartsProps {
  section: 'reasons' | 'languages';
  reasonDistribution?: Array<{ reason: string; total: number; recovered: number; recoveryRate: number }>;
  languageDistribution?: Array<{ language: string; total: number; recovered: number; responseRate: number }>;
}

export default function AnalyticsCharts({
  section,
  reasonDistribution = [],
  languageDistribution = [],
}: AnalyticsChartsProps) {
  const reasonData = useMemo(
    () => reasonDistribution.map((r) => ({ ...r, label: humanizeEnum(r.reason).slice(0, 14) })),
    [reasonDistribution]
  );

  if (section === 'reasons') {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={reasonData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
          <Tooltip />
          <Bar dataKey="recoveryRate" name="Recovery %" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={languageDistribution}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="language" tick={{ fontSize: 12, fill: '#64748b' }} />
        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
        <Tooltip />
        <Legend />
        <Bar dataKey="responseRate" name="Response %" fill="#1f3a6d" radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
