import { fireEvent, screen, waitFor } from '@testing-library/react';

/** Stands in for what jsdom can't do with a file. */
export const drawFiles = () => { URL.createObjectURL = () => 'blob:here'; URL.revokeObjectURL = () => undefined; };

/** Adds a file the way the owner does: open the panel, choose the file, describe it, save it. */
export async function addPicture({ contents = 'data', words = 'Fixture proof', panel = 0, save = true } = {}) {
  const open = () => screen.getAllByRole('button', { name: 'Add a picture or video' })[panel];
  await waitFor(() => expect(open()).toBeEnabled());
  if (open().getAttribute('aria-expanded') !== 'true') fireEvent.click(open());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Choose a file' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Choose a file', { selector: 'input' }), { target: { files: [new File([contents], 'proof.png', { type: 'image/png', lastModified: 1 })] } });
  fireEvent.change(screen.getByLabelText('Describe it, for people who can’t see it'), { target: { value: words } });
  if (save) fireEvent.click(screen.getByRole('button', { name: 'Save it' }));
}
