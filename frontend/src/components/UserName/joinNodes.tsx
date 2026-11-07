import { Fragment } from 'react';
import type { ReactNode } from 'react';

/**
 * Puts separators between elements, like Array.join does for text: names as links read
 * "Ada, Bo and Sam" with `joinNodes(names, ', ', ' and ')`. Each piece gets a `key`
 * (its position), which React needs for a list of elements.
 */
export function joinNodes(nodes: ReactNode[], separator = ', ', lastSeparator = separator) {
  return nodes.map((node, index) => (
    <Fragment key={index}>
      {index > 0 && (index === nodes.length - 1 ? lastSeparator : separator)}
      {node}
    </Fragment>
  ));
}
