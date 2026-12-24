// Test data only: the answers of `GET /connections/:id/interface-links?view=usages`, in the server's shapes
// (`backend/src/connections/services/connections-list.service.ts`, `usageItem`, `ConnectionPhysicalLink`).
import type { ConnectionLinkUsage, NamedDeployment, TargetInterfaceLinks } from './connectionInterfaceLinks';

export const CONNECTION_ID = '3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c01';
export const ORDERS_ID = '6a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c01';
export const STOCK_ID = '6a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c02';
const CRM_ID = '7b3c4d5e-6f70-4b8c-9d0e-1f2a3b4c5d01';
const ERP_ID = '7b3c4d5e-6f70-4b8c-9d0e-1f2a3b4c5d02';
const EAI_ID = '7b3c4d5e-6f70-4b8c-9d0e-1f2a3b4c5d03';
export const LINK_IDS = [1, 2, 3, 4].map((n) => `e1d2c3b4-a596-4877-8695-a4b3c2d1e00${n}`);
export const PRIVATE_BINDING_ID = 'b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c01';

const deployment = (id: string, applicationId: string, environment: string, name: string, reference: string): NamedDeployment => ({
  id, application_id: applicationId, environment, name: null, companies: [], shared: true, alone: true,
  application_name: name, application_reference: reference,
});
const CRM_PROD = deployment('d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e701', CRM_ID, 'prod', 'CRM', 'APP-1');
const ERP_PROD = deployment('d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e702', ERP_ID, 'prod', 'ERP', 'APP-2');
const EAI_PROD = deployment('d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e703', EAI_ID, 'prod', 'EAI', 'APP-3');

function usage(over: Partial<ConnectionLinkUsage> & Pick<ConnectionLinkUsage, 'interface_binding_id' | 'interface_instance_id'>): ConnectionLinkUsage {
  return {
    interface_id: ORDERS_ID, interface_reference: 'INT-1', interface_code: 'ORDERS', interface_name: 'Orders',
    interface_lifecycle: 'active', interface_criticality: 'high', interface_data_class: 'internal', interface_contains_pii: false,
    source_application_id: CRM_ID, target_application_id: ERP_ID, interface_instance_name: null, environment: 'prod',
    leg_type: 'extract', binding_status: 'enabled', source_deployment: CRM_PROD, target_deployment: ERP_PROD,
    ...over,
  };
}

/** Four links of the connection, one usage each: two interfaces, one usage of a QA instance on Prod deployments. */
export const LINKS: TargetInterfaceLinks = {
  items: [
    usage({ interface_binding_id: PRIVATE_BINDING_ID, interface_instance_id: '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e01',
      interface_instance_name: 'North', leg_type: 'direct' }),
    usage({ interface_binding_id: 'b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c02', interface_instance_id: '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e02',
      environment: 'qa', source_deployment: EAI_PROD }),
    usage({ interface_binding_id: 'b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c03', interface_instance_id: '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e03',
      interface_id: STOCK_ID, interface_reference: 'INT-2', interface_code: 'STOCK', interface_name: 'Stock', interface_instance_name: 'South' }),
    usage({ interface_binding_id: 'b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c04', interface_instance_id: '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e04',
      interface_id: STOCK_ID, interface_reference: 'INT-2', interface_code: 'STOCK', interface_name: 'Stock' }),
  ].map((row, n) => ({ id: LINK_IDS[n], notes: null, usage: row })),
  withheld: null,
  interface_count: 2,
  interface_instance_count: 4,
  usage_count: 4,
  link_count: 4,
};

export const WITHHELD: TargetInterfaceLinks = { items: [], withheld: 'applications' };

/** No UUID reaches the screen. */
export const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
