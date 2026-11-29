import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import OperationLineCell from './OperationLineCell';

const sized = (element: Element, scrollWidth: number, clientWidth: number) => {
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: scrollWidth });
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: clientWidth });
};

describe('OperationLineCell', () => {
  it('gives the grid the whole name for its tooltip, shown only when the name is cut', () => {
    const cell = document.createElement('div');
    document.body.appendChild(cell);
    const setTooltip = vi.fn();
    render(
      <OperationLineCell
        {...({ value: 'Microsoft Enterprise (M365 + Azure)', data: { id: 'a', itemNumber: 4 }, eGridCell: cell, setTooltip } as any)}
        notes={<span>Prorated</span>}
      />,
      { container: cell },
    );
    expect(setTooltip).toHaveBeenCalledWith('Microsoft Enterprise (M365 + Azure)', expect.any(Function));
    const isCut = setTooltip.mock.calls[0][1] as () => boolean;
    const link = cell.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/ops/budget/BL-4');

    sized(link, 300, 218);
    expect(isCut()).toBe(true);
    sized(link, 218, 218);
    expect(isCut()).toBe(false);
    cell.remove();
  });
  it('writes a total at the foot of the grid as text, without a link', () => {
    const { container } = render(<OperationLineCell {...({ value: 'Total EUR', data: { id: 'total-EUR' }, node: { rowPinned: 'bottom' } } as any)} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('Total EUR');
  });
});
