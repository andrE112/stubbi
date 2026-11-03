import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { TextArea } from './TextArea.tsx';

afterEach(cleanup);

describe('TextArea', () => {
  it('connects the label to the text area', () => {
    render(<TextArea id="description" label="Description" />);

    // getByLabelText only finds the field when the label is wired up correctly.
    const field = screen.getByLabelText('Description');
    expect(field.tagName).toBe('TEXTAREA');
    expect(field.getAttribute('aria-invalid')).toBeNull();
  });

  it('passes native props through', () => {
    render(<TextArea id="description" label="Description" name="description" rows={8} />);

    const field = screen.getByLabelText('Description') as HTMLTextAreaElement;
    expect(field.name).toBe('description');
    expect(field.rows).toBe(8);
  });

  it('shows the error and links it to the field for screen readers', () => {
    render(<TextArea id="description" label="Description" error="Describe the problem." />);

    const field = screen.getByLabelText('Description');
    expect(screen.getByText('Describe the problem.')).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe('description-error');
  });

  it('can be controlled like a normal textarea', () => {
    function Example() {
      const [value, setValue] = useState('');
      return (
        <TextArea
          id="note"
          label="Note"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      );
    }
    render(<Example />);

    const field = screen.getByLabelText('Note') as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'Line one\nLine two' } });
    expect(field.value).toBe('Line one\nLine two');
  });
});
