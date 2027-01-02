import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, type Mock } from 'vitest';
import { TITLE_FIELD } from './titleField';

/**
 * A new record created at its title: `give` gives the title, `post` is held, `text` is typed over the
 * title meanwhile and the field is left, then the write ends.
 */
export async function typeOverTitleWhileWritten(post: unknown, give: () => Promise<unknown>, text: string) {
  const write = post as Mock;
  const answer = write.getMockImplementation()!;
  let end: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { end = resolve; });
  write.mockImplementation(async (...args: unknown[]) => {
    await held;
    return answer(...args);
  });
  await give();
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  const title = screen.getByRole('textbox', { name: TITLE_FIELD });
  fireEvent.change(title, { target: { value: text } });
  act(() => title.blur());
  await act(async () => { end(); });
}
