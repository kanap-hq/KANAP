import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InterfaceDiagram from './InterfaceDiagram';

const node = (name: string) => ({ id: name, name, onOpen: vi.fn() });
const output = (name: string, inputs: string[], box?: string) => ({ ...node(name), inputs, box, route: 'Job ' + (box ?? name), onRoute: vi.fn() });
const button = (name: string) => screen.getByRole('button', { name: new RegExp('^' + name) });
const lit = (names: string[]) => names.filter(name => getComputedStyle(button(name)).borderColor === getComputedStyle(button(names[0])).borderColor);
const top = (name: string) => [button(name), button(name).parentElement!].map(box => Number.parseFloat(getComputedStyle(box).top)).find(Number.isFinite)!;

describe('InterfaceDiagram', () => {
  afterEach(cleanup);
  const draw = (inputs: string[], outputs: ReturnType<typeof output>[], mode: 'light' | 'dark' = 'light') => render(
    <ThemeProvider theme={createAppTheme(mode)}><InterfaceDiagram inputs={inputs.map(node)} outputs={outputs} /></ThemeProvider>);

  it.each(['light', 'dark'] as const)('highlights the exact transfers of the place under the pointer or the focus (%s)', mode => {
    // SAP feeds A and B, HR feeds B only.
    draw(['SAP', 'HR'], [output('A', ['SAP'], '1'), output('B', ['SAP', 'HR'], '2'), output('C', ['SAP', 'HR'], '2')], mode);
    const all = ['SAP', 'HR', 'Job 1', 'Job 2', 'A', 'B', 'C'];
    const others = (first: string) => lit([first, ...all.filter(name => name !== first)]).sort();
    fireEvent.mouseEnter(button('B'));
    expect(others('B')).toEqual(['B', 'HR', 'Job 2', 'SAP']);
    fireEvent.mouseLeave(button('B'));
    fireEvent.focus(button('SAP'));
    expect(others('SAP')).toEqual(['A', 'B', 'C', 'Job 1', 'Job 2', 'SAP']);
    fireEvent.focus(button('Job 2'));
    expect(others('Job 2')).toEqual(['B', 'C', 'HR', 'Job 2', 'SAP']);
  });

  it('gives linked cards their own rows, centred, with one box for the outputs that share it', () => {
    draw(['SAP', 'HR'], [output('A', ['SAP'], '1'), output('B', ['SAP'], '1'), output('C', ['SAP'], '1'), output('D', ['HR'])]);
    expect(top('SAP')).toBe(top('B'));
    expect(top('Job 1')).toBe(top('B'));
    expect(top('HR')).toBe(top('D'));
    expect(top('D')).toBeGreaterThan(top('C'));
    expect(screen.getAllByRole('button')).toHaveLength(8);
  });
});
