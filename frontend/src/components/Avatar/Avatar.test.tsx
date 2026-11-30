import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Avatar, initials } from './Avatar.tsx';

afterEach(cleanup);

describe('initials', () => {
  it('takes the first letters of the first and the last name', () => {
    expect(initials('Lena Hofer')).toBe('LH');
    expect(initials('Anna Maria van der Berg')).toBe('AB');
    expect(initials('  sam   support ')).toBe('SS');
  });

  it('copes with a single name and an empty one', () => {
    expect(initials('Cher')).toBe('C');
    expect(initials('')).toBe('?');
  });
});

describe('Avatar', () => {
  it('is hidden from screen readers and keeps its colour for the same person', () => {
    const { container } = render(
      <>
        <Avatar name="Lena Hofer" id={7} />
        <Avatar name="Lena Hofer" id={7} />
        <Avatar name="Sam Support" id={8} />
      </>,
    );
    const [first, again, other] = [...container.querySelectorAll('span')];
    expect(first!.getAttribute('aria-hidden')).toBe('true');
    expect(first!.textContent).toBe('LH');
    expect(again!.className).toBe(first!.className);
    expect(other!.className).not.toBe(first!.className);
  });
});
