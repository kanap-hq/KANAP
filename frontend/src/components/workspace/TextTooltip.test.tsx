import React from 'react';
import { Button, IconButton, TextField } from '@mui/material';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import TextTooltip from './TextTooltip';

describe('TextTooltip', () => {
  it('preserves the button name and action and dismisses the keyboard description with Escape', async () => {
    const user = userEvent.setup();
    const clicked = vi.fn();
    render(
      <TextTooltip asChild title="Open the selected record">
        <IconButton aria-label="Open" onClick={clicked} />
      </TextTooltip>,
    );
    const button = screen.getByRole('button', { name: 'Open' });
    expect(button).not.toHaveAttribute('title');
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Open the selected record');
    expect(button).toHaveAccessibleName('Open');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(clicked).toHaveBeenCalledOnce();
  });

  it('shows whole the text a field cuts, and nothing on a text that fits', async () => {
    render(<TextTooltip cutOnly title="Nightly orders export"><input aria-label="Job" defaultValue="Nightly orders export" /></TextTooltip>);
    const field = screen.getByRole('textbox');
    Object.defineProperty(field, 'clientWidth', { configurable: true, value: 90 });
    Object.defineProperty(field, 'scrollWidth', { configurable: true, value: 90 });
    fireEvent.mouseEnter(field.parentElement!);
    fireEvent.mouseOver(field.parentElement!);
    expect(screen.queryByRole('tooltip')).toBeNull();
    Object.defineProperty(field, 'scrollWidth', { configurable: true, value: 140 });
    fireEvent.mouseLeave(field.parentElement!);
    fireEvent.mouseEnter(field.parentElement!);
    fireEvent.mouseOver(field.parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Nightly orders export');
  });

  it('leaves a full-width field its width', () => {
    render(<TextTooltip asChild title="Sales > Orders"><TextField fullWidth disabled={false} inputProps={{ 'aria-label': 'Process' }} /></TextTooltip>);
    expect(screen.getByRole('textbox').closest('span')).toHaveStyle({ display: 'flex' });
  });

  it('explains a disabled action without enabling it or adding a tab stop', async () => {
    const clicked = vi.fn();
    render(
      <TextTooltip asChild title="Choose a project">
        <Button disabled onClick={clicked}>Save</Button>
      </TextTooltip>,
    );
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toBeDisabled();
    const wrapper = button.parentElement!;
    expect(wrapper.tabIndex).toBe(-1);
    fireEvent.mouseOver(wrapper);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Choose a project');
    fireEvent.click(wrapper);
    expect(clicked).not.toHaveBeenCalled();
  });
});
