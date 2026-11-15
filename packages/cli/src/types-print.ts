// The window types as `cmd open --types` and `cmd window types` print them: one row each, or JSON.

import type { WindowTypeInfo } from "@cmd/protocol";

export function printTypes(types: WindowTypeInfo[], json: boolean): void {
  if (json) return console.log(JSON.stringify(types, null, 2));
  for (const t of types) {
    const o = t.opens;
    const what = [o.folders && "folders", o.schemes?.join("/"), o.extensions?.length && `${o.extensions.length} extensions`, o.text && "text"].filter(Boolean).join(", ");
    console.log(`${t.kind.padEnd(16)} ${t.title.padEnd(14)} ${what}`);
  }
}
