import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { expectAnchoredLeft, expectAnchoredRight, placeAnchor, stubPopoverPaperWidth } from '../../../test/popoverAnchor';
import TechnologyVersionPicker from './TechnologyVersionPicker';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

const anchors: HTMLElement[] = [];

function anchorAt(box: { left: number; top: number; width: number; height: number }) {
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  anchors.push(anchor);
  placeAnchor(anchor, box);
  return anchor;
}

function renderPicker(align?: 'left' | 'right') {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <TechnologyVersionPicker
        anchorEl={anchorAt(align === 'right'
          ? { left: 900, top: 200, width: 32, height: 32 }
          : { left: 280, top: 80, width: 160, height: 32 })}
        align={align}
        versions={[{ id: 'v-8', label: '8.2' }]}
        onPick={vi.fn()}
        onClose={vi.fn()}
      />
    </ThemeProvider>,
  );
  expect(screen.getByRole('option', { name: '8.2' })).toBeTruthy();
}

describe('TechnologyVersionPicker anchor', () => {
  const innerWidth = window.innerWidth;
  let restoreWidth: () => void = () => undefined;

  beforeEach(() => {
    window.innerWidth = 1280;
    restoreWidth = stubPopoverPaperWidth();
  });

  afterEach(() => {
    window.innerWidth = innerWidth;
    restoreWidth();
    anchors.splice(0).forEach((anchor) => anchor.remove());
  });

  it('opens under an Add anchor, on the button left edge', () => {
    renderPicker();
    const paper = document.querySelector('.MuiPopover-paper') as HTMLElement;
    expect(getComputedStyle(paper).width).toBe('300px');
    expectAnchoredLeft({ left: 280, bottom: 112 });
  });

  it('stays right-aligned on a row anchor', () => {
    renderPicker('right');
    expectAnchoredRight(932, 300);
  });
});

describe('TechnologyVersionPicker typed label', () => {
  const versions = [
    { id: 'v-sp1', label: '11 SP1' },
    { id: 'v-2022', label: '2022' },
    { id: 'v-lts', label: '22.04 LTS' },
  ];
  const CREATE = 'workspace.technology.versionPicker.create';

  function typeIn(text: string) {
    const onPick = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <TechnologyVersionPicker anchorEl={anchorAt({ left: 280, top: 80, width: 160, height: 32 })} versions={versions} onPick={onPick} onClose={vi.fn()} />
      </ThemeProvider>,
    );
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: text } });
    return { onPick, enter: () => fireEvent.keyDown(input, { key: 'Enter' }) };
  }

  afterEach(() => {
    anchors.splice(0).forEach((anchor) => anchor.remove());
  });

  it('offers the version the server finds for an edition, never its creation', () => {
    const { onPick, enter } = typeIn('2022 Datacenter');
    expect(screen.getByRole('option', { name: '2022' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: CREATE })).toBeNull();
    enter();
    expect(onPick).toHaveBeenCalledWith({ technology_version_id: 'v-2022' });
  });

  it('offers the catalog version a short label names', () => {
    const { onPick, enter } = typeIn('22.04');
    expect(screen.queryByRole('option', { name: CREATE })).toBeNull();
    enter();
    expect(onPick).toHaveBeenCalledWith({ technology_version_id: 'v-lts' });
  });

  it('offers to create a label that names another version', () => {
    typeIn('11');
    expect(screen.getByRole('option', { name: CREATE })).toBeTruthy();
    expect(screen.getByRole('option', { name: '11 SP1' })).toBeTruthy();
  });
});

describe('TechnologyVersionPicker exact number', () => {
  const versions = [{ id: 'v-132', label: '13.2' }, { id: 'v-133', label: '13.3', cpe_version: null, build_prefixes: ['13.3', '14.0'] }];
  const OTHER = 'workspace.technology.versionPicker.exactOther';

  function open(installed?: string | null, editing = true) {
    const onPick = vi.fn();
    const onNumber = vi.fn();
    const onClose = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <TechnologyVersionPicker
          anchorEl={anchorAt({ left: 280, top: 80, width: 160, height: 32 })}
          versions={versions}
          {...(editing ? { current: 'v-132', installed, onNumber } : {})}
          onPick={onPick}
          onClose={onClose}
        />
      </ThemeProvider>,
    );
    const input = screen.getByLabelText('workspace.technology.versionPicker.exact') as HTMLInputElement;
    const type = (value: string) => fireEvent.change(input, { target: { value } });
    return { onPick, onNumber, onClose, input, type };
  }

  afterEach(() => {
    anchors.splice(0).forEach((anchor) => anchor.remove());
  });

  it('says a number is one of another version, and saves it as it is', () => {
    const { type, input, onNumber } = open('13.2.9');
    expect(screen.queryByText(OTHER)).toBeNull();
    type('17.2');
    expect(screen.getByText(OTHER)).toBeTruthy();
    // Against the version typed, before the one the link has.
    type('13.3.1');
    expect(screen.getByText(OTHER)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '13.3' } });
    expect(screen.queryByText(OTHER)).toBeNull();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onNumber).toHaveBeenCalledWith({ installed_version: '13.3.1' });
  });

  // A line that came or went under the mouse moved the panel, and the click took the next version.
  it('changes nothing when a version is pointed at', () => {
    const { type } = open('13.2.9');
    const panel = () => (document.querySelector('.MuiPopover-paper') as HTMLElement).textContent;
    for (const number of ['13.3.1', '13.2.7']) {
      type(number);
      const before = panel();
      for (const name of ['13.3', '13.2']) {
        const option = screen.getByRole('option', { name });
        fireEvent.mouseEnter(option);
        expect(panel()).toBe(before);
        fireEvent.focus(option);
        expect(panel()).toBe(before);
        fireEvent.blur(option);
        fireEvent.mouseLeave(option);
      }
    }
  });

  it('says nothing while no version is known', () => {
    open(undefined, false).type('17.2');
    expect(screen.queryByText(OTHER)).toBeNull();
  });

  // The cursor is in the search field when the panel opens: a full number typed there is one.
  it('takes a full number typed in the search field as one of its version', () => {
    const { onPick, onNumber } = open('13.2.1');
    const search = screen.getByRole('combobox');
    const options = () => screen.getAllByRole('option').map((option) => option.textContent);
    fireEvent.change(search, { target: { value: '13.2.9' } });
    expect(options()).toEqual(['13.2 13.2.9', 'workspace.technology.versionPicker.create']);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onNumber).toHaveBeenCalledWith({ installed_version: '13.2.9' });
    fireEvent.change(search, { target: { value: '14.0.2' } });
    fireEvent.click(screen.getByRole('option', { name: '13.3 14.0.2' }));
    expect(onPick).toHaveBeenCalledWith({ technology_version_id: 'v-133', installed_version: '14.0.2' });
    fireEvent.change(search, { target: { value: '15.1.2' } });
    expect(options()).toEqual(['workspace.technology.versionPicker.create']);
  });

  it('closes when the number typed is the one the link has, and sends both on a new link', () => {
    const kept = open('13.2.9');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '13.2.9' } });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(kept.onClose).toHaveBeenCalled();
    expect(kept.onNumber).not.toHaveBeenCalled();
    cleanup();
    const added = open(undefined, false);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'v13.2.9' } });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(added.onPick).toHaveBeenCalledWith({ technology_version_id: 'v-132', installed_version: 'v13.2.9' });
  });

  it('sends the number typed with the version chosen', () => {
    const { onPick, type } = open(undefined, false);
    type(' 13.3.1 ');
    fireEvent.click(screen.getByRole('option', { name: '13.3' }));
    expect(onPick).toHaveBeenCalledWith({ technology_version_id: 'v-133', installed_version: '13.3.1' });
  });

  it('leaves the number to the server when another version is chosen and it was not touched', () => {
    const { onPick, input } = open('13.2.9');
    expect(input.value).toBe('13.2.9');
    fireEvent.click(screen.getByRole('option', { name: '13.3' }));
    expect(onPick).toHaveBeenCalledWith({ technology_version_id: 'v-133' });
  });

  it('saves the number alone with Enter, and clears it when emptied', () => {
    const { onNumber, input, type } = open('13.2.7');
    type('13.2.9');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onNumber).toHaveBeenLastCalledWith({ installed_version: '13.2.9' });
    type('');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onNumber).toHaveBeenLastCalledWith({ installed_version: null });
  });

  it('saves on a click away, and leaves the link as it is with Escape', () => {
    const { onNumber, onClose, input, type } = open(null);
    type('13.2.9');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onNumber).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector('.MuiBackdrop-root') as HTMLElement);
    expect(onNumber).toHaveBeenCalledWith({ installed_version: '13.2.9' });
  });

  it('closes without a write when nothing changed', () => {
    const { onNumber, onClose, input } = open('13.2.9');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onNumber).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
