import type { Bindings } from "./types";

export async function servicesByPool(env: Bindings, organizationId: string, projectId?: string, poolId?: string) {
  const rows = await env.DB.prepare(`
    SELECT p.id AS pool_id,a.terms_json
    FROM capacity_pools p
    JOIN agreements parent ON parent.id=p.agreement_id AND parent.organization_id=p.organization_id AND parent.state='active'
    JOIN agreements a ON a.organization_id=p.organization_id AND a.state='active'
      AND (a.id=parent.id OR (a.parent_id=parent.id AND a.kind='addon'))
      AND (a.project_id IS NULL OR a.project_id=COALESCE(?,p.project_id))
    WHERE p.organization_id=? AND p.state='active' AND (? IS NULL OR p.id=?)
      AND (? IS NULL OR p.project_id IS NULL OR p.project_id=?)
    ORDER BY p.id,CASE WHEN a.id=parent.id THEN 0 ELSE 1 END,a.id
  `).bind(projectId ?? null, organizationId, poolId ?? null, poolId ?? null, projectId ?? null, projectId ?? null)
    .all<{ pool_id: string; terms_json: string }>();
  const pools = new Map<string, Map<string, string>>();
  for (const row of rows.results) {
    const values: unknown = JSON.parse(row.terms_json).services;
    if (!Array.isArray(values)) continue;
    const names = pools.get(row.pool_id) ?? new Map<string, string>();
    pools.set(row.pool_id, names);
    for (const value of values) {
      if (typeof value !== "string" || !value.trim()) continue;
      const name = value.trim();
      if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
  }
  return new Map([...pools].map(([id, names]) => [id, [...names.values()]]));
}

export async function servicesForPool(env: Bindings, organizationId: string, poolId: string, projectId: string) {
  return (await servicesByPool(env, organizationId, projectId, poolId)).get(poolId) ?? [];
}
