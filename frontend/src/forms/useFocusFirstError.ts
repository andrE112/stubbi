import { useEffect } from 'react';
import type { RefObject } from 'react';

/**
 * After a form was sent and came back with field errors, puts the keyboard focus on the
 * first field with an error (WCAG 3.3.1). Without this the focus stays on the submit
 * button: someone using a screen reader would hear nothing, and a keyboard user would have
 * to find the field first. On the field, the screen reader reads its label and, through
 * `aria-describedby`, the error message under it.
 *
 * The field components (TextField, Select, ...) mark a field with an error with
 * aria-invalid="true", so the first such element inside the form is the one to focus.
 *
 * `fieldErrors` must be the object the route's action returned (e.g. `fetcher.data?.fieldErrors`),
 * not a copy made while rendering: the effect runs again whenever it is a different object,
 * which is exactly once per answer from the action. A copy would be new on every render and
 * pull the focus back while the person types.
 */
export function useFocusFirstError(
  formRef: RefObject<HTMLFormElement | null>,
  fieldErrors: Record<string, string> | null | undefined,
): void {
  useEffect(() => {
    if (!fieldErrors || Object.keys(fieldErrors).length === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [formRef, fieldErrors]);
}
