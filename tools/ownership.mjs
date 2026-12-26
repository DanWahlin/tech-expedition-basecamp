const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();

// Azure lists a Foundry project without tags. A child resource belongs to the run when its parent does.
// Application Insights adds a "Failure Anomalies" alert rule without tags. The rule belongs to the
// run only when it watches this run's own Application Insights resource and nothing else.
export function unownedResources(items, owned, alertScope) {
  const parents = items.filter(item => owned(item.tags)).map(item => `${item.id}/`.toLowerCase());
  const insights = items.filter(item => owned(item.tags) && same(item.type, 'Microsoft.Insights/components'));
  return items.filter(item => {
    if (owned(item.tags) || parents.some(parent => item.id.toLowerCase().startsWith(parent))) return false;
    if (!same(item.type, 'microsoft.alertsmanagement/smartDetectorAlertRules')) return true;
    const scope = alertScope(item.id);
    return scope?.length !== 1 || !insights.some(({ id }) => same(id, scope[0]));
  });
}
