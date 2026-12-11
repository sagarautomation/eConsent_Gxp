import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  FileEdit,
  Lock,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { ConsentStatus, IcfStatus } from '../../shared/types.ts';

type BadgeVariant = ConsentStatus | IcfStatus | 'LOCKED' | 'UNLOCKED';

interface StatusBadgeProps {
  status: BadgeVariant;
  testId?: string;
}

const STATUS_CONFIG: Record<
  BadgeVariant,
  { label: string; classes: string; Icon: typeof CheckCircle2 }
> = {
  ACTIVE: {
    label: 'Approved / Active',
    classes: 'text-emerald-800 bg-emerald-50 border-emerald-200',
    Icon: CheckCircle2,
  },
  DRAFT: {
    label: 'Draft',
    classes: 'text-slate-700 bg-slate-100 border-slate-200',
    Icon: FileEdit,
  },
  SUPERSEDED: {
    label: 'Superseded',
    classes: 'text-slate-600 bg-slate-50 border-slate-200',
    Icon: Archive,
  },
  ASSIGNED: {
    label: 'Assigned — Review Required',
    classes: 'text-blue-800 bg-blue-50 border-blue-200',
    Icon: Clock,
  },
  QUIZ_PASSED: {
    label: 'Quiz Passed — Ready to Sign',
    classes: 'text-indigo-800 bg-indigo-50 border-indigo-200',
    Icon: CheckCircle2,
  },
  PENDING_COUNTERSIGNATURE: {
    label: 'Pending Countersignature',
    classes: 'text-amber-800 bg-amber-50 border-amber-200',
    Icon: Clock,
  },
  CONSENTED: {
    label: 'Consented (Executed)',
    classes: 'text-emerald-800 bg-emerald-50 border-emerald-200',
    Icon: CheckCircle2,
  },
  RECONSENT_REQUIRED: {
    label: 'Re-Consent Required',
    classes: 'text-amber-900 bg-amber-50 border-amber-300',
    Icon: AlertTriangle,
  },
  WITHDRAWN: {
    label: 'Withdrawn',
    classes: 'text-red-800 bg-red-50 border-red-200',
    Icon: XCircle,
  },
  LOCKED: {
    label: 'Locked',
    classes: 'text-red-800 bg-red-50 border-red-200',
    Icon: Lock,
  },
  UNLOCKED: {
    label: 'Active Account',
    classes: 'text-emerald-800 bg-emerald-50 border-emerald-200',
    Icon: ShieldAlert,
  },
};

export function StatusBadge({ status, testId }: StatusBadgeProps) {
  const cfg = STATUS_CONFIG[status];
  const Icon = cfg.Icon;
  return (
    <span
      data-testid={testId ?? `status-badge-${status.toLowerCase()}`}
      aria-label={`Status: ${cfg.label}`}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium border rounded whitespace-nowrap shrink-0 ${cfg.classes}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}
