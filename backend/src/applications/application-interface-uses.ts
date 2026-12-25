/**
 * What prevents deleting application `a`, including a middleware deployment the interface
 * does not declare. Count an interface only once.
 */
export const APPLICATION_INTERFACE_USES = `
  SELECT i.id FROM interfaces i
   WHERE i.tenant_id = a.tenant_id AND (i.source_application_id = a.id OR i.target_application_id = a.id)
  UNION SELECT l.interface_id FROM interface_legs l
   WHERE l.tenant_id = a.tenant_id AND a.id IN (l.source_application_id, l.target_application_id, l.from_relay_id, l.to_relay_id)
  UNION SELECT m.interface_id FROM interface_middleware_applications m
   WHERE m.tenant_id = a.tenant_id AND m.application_id = a.id
  UNION SELECT b.interface_id FROM app_instances d
    JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND (b.source_instance_id = d.id OR b.target_instance_id = d.id)
   WHERE d.tenant_id = a.tenant_id AND d.application_id = a.id
  UNION SELECT c.interface_id FROM app_instances d
    JOIN interface_jobs j ON j.tenant_id = d.tenant_id AND j.runner_instance_id = d.id
    JOIN interface_binding_jobs c ON c.tenant_id = j.tenant_id AND c.job_id = j.id
   WHERE d.tenant_id = a.tenant_id AND d.application_id = a.id`;
