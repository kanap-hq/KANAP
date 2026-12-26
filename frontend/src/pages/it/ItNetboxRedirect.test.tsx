import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import ItNetboxRedirect from './ItNetboxRedirect';

function Landed() {
  const { pathname, search } = useLocation();
  return <div data-testid="landed">{`${pathname}${search}`}</div>;
}

describe('ItNetboxRedirect', () => {
  const landing = (from: string) => {
    render(
      <MemoryRouter initialEntries={[from]}>
        <Routes>
          <Route path="/it/netbox" element={<ItNetboxRedirect />} />
          <Route path="*" element={<Landed />} />
        </Routes>
      </MemoryRouter>,
    );
    return screen.getByTestId('landed').textContent;
  };

  it.each([
    ['/it/netbox', '/it/inventory?source=netbox'],
    ['/it/netbox?state=ambiguous', '/it/inventory?source=netbox'],
    ['/it/netbox?state=missing', '/it/inventory?source=netbox'],
    ['/it/netbox?state=ignored', '/it/inventory?source=netbox&list=set_aside'],
    ['/it/netbox?state=linked', '/it/inventory?source=netbox&list=linked'],
    ['/it/netbox?view=mappings', '/it/settings/netbox'],
  ])('sends %s to %s', (from, to) => {
    expect(landing(from)).toBe(to);
  });
});
