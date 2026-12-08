/** The agreed text is a booking snapshot, never a lookup of today's policy. */
export function policySnapshotItems(record: Record<string, unknown>, t: (key: string) => string) {
  if (!record.cancellationPolicyType && !record.cancellationPolicyId) return []
  const captured = typeof record.cancellationPolicyName === 'string' && record.cancellationPolicyName !== ''
  const unknown = t('hospitality_core.collection.policySnapshotLegacy')
  return [
    {
      id: 'agreed-policy-name',
      label: t('hospitality_core.collection.policySnapshotName'),
      value: captured ? String(record.cancellationPolicyName) : unknown,
    },
    {
      id: 'agreed-policy-description',
      label: t('hospitality_core.collection.policySnapshotDescription'),
      value: captured ? String(record.cancellationPolicyDescription ?? '') || '—' : unknown,
    },
  ]
}
