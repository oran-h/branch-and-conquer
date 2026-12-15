/**
 * The attribute that tells assistive technology which key a button's
 * shortcut uses (#476), for buttons that show the key as a `<kbd>` hint.
 * Pass the same key as that hint. ARIA writes the spacebar as "Space".
 */
export const keyShortcuts = (key: string): string =>
  ` aria-keyshortcuts="${key}"`;
