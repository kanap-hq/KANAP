/**
 * What prevents deleting application `a`, including a middleware deployment the interface
 * does not declare. Count an interface only once. An independent shared definition also
 * protects its applications and the deployments and tools its configurations still name.
 */
export const APPLICATION_INTERFACE_USES = `
  SELECT i.id FROM interfaces i
   WHERE i.tenant_id = a.tenant_id AND (i.source_application_id = a.id OR i.target_application_id = a.id)
  UNION SELECT l.interface_id FROM interface_legs l
   WHERE l.tenant_id = a.tenant_id AND a.id IN (l.source_application_id, l.target_application_id, l.from_relay_id, l.to_relay_id)
  UNION SELECT m.interface_id FROM interface_middleware_applications m
   WHERE m.tenant_id = a.tenant_id AND m.application_id = a.id
  UNION SELECT b.interface_id FROM interface_bindings b
   WHERE b.tenant_id = a.tenant_id AND b.integration_tool_application_id = a.id
  UNION SELECT b.interface_id FROM app_instances d
    JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND (b.source_instance_id = d.id OR b.target_instance_id = d.id OR b.job_runner_instance_id = d.id)
   WHERE d.tenant_id = a.tenant_id AND d.application_id = a.id
  UNION SELECT coalesce(l.interface_id, s.id) FROM interface_shared_legs s
    LEFT JOIN interface_legs l ON l.tenant_id = s.tenant_id AND l.shared_leg_id = s.id
   WHERE s.tenant_id = a.tenant_id AND (s.business_application_id = a.id OR s.middleware_application_id = a.id)
  UNION SELECT coalesce(b.interface_id, c.shared_leg_id, c.id) FROM interface_shared_configs c
    LEFT JOIN interface_bindings b ON b.tenant_id = c.tenant_id AND b.shared_config_id = c.id
   WHERE c.tenant_id = a.tenant_id AND (c.integration_tool_application_id = a.id
      OR EXISTS (SELECT 1 FROM app_instances d
                  WHERE d.tenant_id = c.tenant_id AND d.id IN (c.source_instance_id, c.target_instance_id, c.job_runner_instance_id) AND d.application_id = a.id))`;
