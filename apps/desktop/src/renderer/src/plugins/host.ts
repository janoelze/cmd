// The app's own modules that plugins import (modules.ts says which and how): loaded in a chunk
// of their own the first time a plugin with a view half loads, so an app without plugins never
// parses the kit facade. React, ReactDOM and @cmd/ui are the instances the app already runs.

import * as React from "react";
import * as JsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as ApiView from "@cmd/api/view";
import * as ApiReact from "@cmd/api/react";
import * as ApiUi from "@cmd/api/ui";
import * as ApiTokens from "@cmd/api/tokens";
import type { HostModule } from "./modules.ts";

export const modules: Record<HostModule, object> = {
  "@cmd/api/view": ApiView,
  "@cmd/api/react": ApiReact,
  "@cmd/api/ui": ApiUi,
  "@cmd/api/tokens": ApiTokens,
  react: React,
  "react/jsx-runtime": JsxRuntime,
  "react-dom": ReactDOM,
  "react-dom/client": ReactDOMClient,
};
