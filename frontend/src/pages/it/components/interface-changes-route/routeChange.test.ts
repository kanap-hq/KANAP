import { describe, expect, it } from 'vitest';
import { routeChangeOf } from './routeChange';

const ID = 'b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const ERP = '1a2b3c4d-1111-4aaa-8bbb-000000000001';
const asked = { response: { status: 409, data: { code: 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED', message: 'Preview it before applying it.' } } };

describe('routeChangeOf', () => {
  it('turns the refused write into the command of the same values', () => {
    expect(routeChangeOf(asked, ID, { integration_route_type: 'direct', middleware_application_ids: [] })).toEqual({
      operation: 'change_interface_route', interface_id: ID, integration_route_type: 'direct', middleware_application_ids: [],
    });
    expect(routeChangeOf(asked, ID, { source_application_id: ERP })).toEqual({ operation: 'change_interface_route', interface_id: ID, source_application_id: ERP });
  });

  it('leaves any other refusal, and a write the command cannot carry, to today\'s path', () => {
    expect(routeChangeOf({ response: { status: 409, data: { code: 'retry' } } }, ID, { source_application_id: ERP })).toBeNull();
    expect(routeChangeOf({ response: { status: 400, data: { code: 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED' } } }, ID, { source_application_id: ERP })).toBeNull();
    expect(routeChangeOf(asked, ID, { source_application_id: '' })).toBeNull();
    expect(routeChangeOf(asked, ID, { source_application_id: ERP, name: 'Orders' })).toBeNull();
  });
});
