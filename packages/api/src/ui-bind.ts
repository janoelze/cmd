// The UI facade's binding of a kit component to the props the API owns (ui.ts, ui-window.ts):
// internal to @cmd/api, not part of its surface.

import type { ComponentProps, FC } from "react";

/**
 * A kit component under the API's props: tsc checks that it accepts them (their types) and
 * still takes every one of them (their names), else names the props it dropped.
 */
export const bind =
  <A,>() =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <C extends FC<A> & FC<any>>(c: C, ..._: [Exclude<keyof A, keyof ComponentProps<C>>] extends [never] ? [] : [kitDropped: Exclude<keyof A, keyof ComponentProps<C>>]): FC<A> =>
    c;

