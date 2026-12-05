import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsGroup, SettingsSection } from './SettingsSection';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('SettingsSection', () => {
  it('puts what a list is for in a tooltip beside its title', () => {
    render(<SettingsSection title="Domains" description="Assets / Identity section" hint="Active Directory or DNS domains of your assets.">rows</SettingsSection>);
    expect(screen.getByText('Domains')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Active Directory or DNS domains of your assets.' })).toBeTruthy();
  });

  it('folds a section from its header: a button named after the section, with its state and its description', () => {
    render(<SettingsSection title="Domains" description="Assets / Identity section">rows</SettingsSection>);
    const header = screen.getByRole('button', { name: 'Domains' });
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(header).toHaveAccessibleDescription('Assets / Identity section');
    fireEvent.click(header);
    expect(screen.getByRole('button', { name: 'Domains' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows no icon for a list whose rows say what it is', () => {
    render(<SettingsSection title="Access methods" description="Applications / Access method selector">rows</SettingsSection>);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('tells when a collapsible section opens and folds', () => {
    const onExpandedChange = vi.fn();
    render(<SettingsSection title="Domains" onExpandedChange={onExpandedChange}>rows</SettingsSection>);
    const title = screen.getByRole('button', { name: /^Domains/ });
    fireEvent.click(title);
    expect(onExpandedChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(title);
    expect(onExpandedChange).toHaveBeenLastCalledWith(false);
    expect(onExpandedChange).toHaveBeenCalledTimes(2);
  });

  it('opens a collapsible section at each request of its page, the person still able to fold it', () => {
    const onExpandedChange = vi.fn();
    const { rerender } = render(<SettingsSection title="Domains" onExpandedChange={onExpandedChange}><p>rows</p></SettingsSection>);
    const title = screen.getByRole('button', { name: /^Domains/ });
    expect(title.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('rows')).toBeNull();
    const first = {};
    rerender(<SettingsSection title="Domains" openRequest={first} onExpandedChange={onExpandedChange}><p>rows</p></SettingsSection>);
    expect(title.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('rows')).toBeTruthy();
    fireEvent.click(title);
    expect(onExpandedChange).toHaveBeenLastCalledWith(false);
    expect(title.getAttribute('aria-expanded')).toBe('false');
    // The same request again changes nothing; a new one opens it again.
    rerender(<SettingsSection title="Domains" openRequest={first} onExpandedChange={onExpandedChange}><p>rows</p></SettingsSection>);
    expect(title.getAttribute('aria-expanded')).toBe('false');
    rerender(<SettingsSection title="Domains" openRequest={{}} onExpandedChange={onExpandedChange}><p>rows</p></SettingsSection>);
    expect(title.getAttribute('aria-expanded')).toBe('true');
  });

  it('titles a group without a sentence under it', () => {
    const { container } = render(<SettingsGroup title="Locations"><div /></SettingsGroup>);
    expect(container.textContent).toBe('Locations');
  });

  it('draws a flat section as its title and its fields, with the hint beside the title and nothing under it', () => {
    render(<SettingsSection variant="flat" title="Computed split" hint="Percentages of the year." description="Not shown"><p>rows</p></SettingsSection>);
    const section = screen.getByRole('region', { name: 'Computed split' });
    expect(screen.getByRole('heading', { level: 2, name: 'Computed split' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Percentages of the year.' })).toBeTruthy();
    expect(section.textContent).toBe('Computed splitrows');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the save state of a flat section with an autosave of its own, on the right of its title', () => {
    const { rerender } = render(<SettingsSection variant="flat" title="Objective" status="saving"><p>fields</p></SettingsSection>);
    const section = screen.getByRole('region', { name: 'Objective' });
    const status = screen.getByRole('status');
    expect(section.contains(status)).toBe(true);
    expect(status.textContent).toBe('common:status.saving');
    rerender(<SettingsSection variant="flat" title="Objective" status="error"><p>fields</p></SettingsSection>);
    expect(screen.getByRole('status').textContent).toBe('common:status.notSaved');
    rerender(<SettingsSection variant="flat" title="Objective" status="idle"><p>fields</p></SettingsSection>);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('says nothing while a typed value waits in a flat section with an autosave of its own', () => {
    const { rerender } = render(<SettingsSection variant="flat" title="Objective" status="pending"><p>fields</p></SettingsSection>);
    const status = screen.getByRole('status');
    expect(screen.getByRole('region', { name: 'Objective' }).contains(status)).toBe(true);
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status.textContent).toBe('');
    rerender(<SettingsSection variant="flat" title="Objective" status="saving"><p>fields</p></SettingsSection>);
    expect(screen.getByRole('status').textContent).toBe('common:status.saving');
  });

  it('puts a grey word beside the title of a section given a tag, and none otherwise', () => {
    const { rerender } = render(<SettingsSection variant="flat" title="Limits" tag="installation"><p>fields</p></SettingsSection>);
    const heading = screen.getByRole('heading', { level: 2, name: 'Limits' });
    expect(heading.parentElement?.textContent).toBe('Limitsinstallation');
    expect(screen.getByRole('region', { name: 'Limits' })).toBeTruthy();
    rerender(<SettingsSection title="Limits" tag="installation">rows</SettingsSection>);
    expect(screen.getByText('installation')).toBeTruthy();
    rerender(<SettingsSection variant="flat" title="Limits"><p>fields</p></SettingsSection>);
    expect(screen.queryByText('installation')).toBeNull();
  });
});
