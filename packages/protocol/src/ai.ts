// AI providers (docs/17-ai.md): one place every feature gets a model from. The
// user brings a key for at least one provider (onboarding or Settings → AI), or
// switches on a plan: an agent CLI they signed in to themselves, which cmd runs
// as them (docs/65, kind "cli"). Features ask the core's AiService for a tier and
// name their purpose, never a model; each tier resolves to the newest model of a
// family the key can use unless pinned, and ai.plan.purposes says which purposes
// a switched-on plan serves.

import type { Def } from "./settings.ts";

/** Quality for agent loops (Magic), or speed for short tasks (summaries, notifications). */
export type AiTier = "smart" | "fast";

export const AI_PROVIDERS = {
  anthropic: {
    kind: "key",
    title: "Anthropic",
    /** What its models are called, for copy ("Claude models"). */
    models: "Claude",
    keySecret: "ai.anthropic.apiKey",
    keyUrl: "https://console.anthropic.com/settings/keys",
    tiers: { smart: "ai.anthropic.model", fast: "ai.anthropic.fastModel" },
  },
  openai: {
    kind: "key",
    title: "OpenAI",
    models: "GPT",
    keySecret: "ai.openai.apiKey",
    keyUrl: "https://platform.openai.com/api-keys",
    tiers: { smart: "ai.openai.model", fast: "ai.openai.fastModel" },
  },
} as const;
/** A provider used by API key. */
export type AiProvider = keyof typeof AI_PROVIDERS;
export const AI_PROVIDER_IDS = Object.keys(AI_PROVIDERS) as AiProvider[];

export function isAiProvider(p: string): p is AiProvider {
  return Object.hasOwn(AI_PROVIDERS, p);
}

/** A tier's setting value that lets the core pick the model. */
export const AUTO_MODEL = "auto";

/** A model a provider offers to the user's key (ai.models). */
export interface AiModel {
  id: string;
  /** Display name, where the provider gives one. */
  name: string;
  /** Release time, ms (newest first in lists). */
  created?: number;
}

/** The model a tier uses right now. */
export interface AiModelChoice {
  id: string;
  name: string;
  /** Picked by the core (the setting is "auto"), not pinned by the user. */
  auto: boolean;
}

export interface AiProviderStatus {
  /** Whether a key is stored, and its last four characters. */
  key: { set: boolean; hint?: string };
  /**
   * none: no key. ok: the provider accepted it. unchecked: stored but not
   * confirmed yet (offline, or not asked yet). rejected: the provider refused it.
   */
  state: "none" | "ok" | "unchecked" | "rejected";
  /** Why it is rejected, or why checking failed. */
  error?: string;
  /** What each tier resolves to (absent without a key). */
  models?: Record<AiTier, AiModelChoice>;
}

export interface AiStatus {
  /** A provider with a key the provider hasn't refused, or a switched-on plan: AI features can run. */
  ready: boolean;
  /** The provider features use: ai.provider if it has a key, else one that does. */
  provider: AiProvider | null;
  providers: Record<AiProvider, AiProviderStatus>;
  /** The agent CLIs as providers (absent from an older core). */
  plans?: Record<AiCliProvider, AiPlanStatus>;
}

// ── plans: agent CLIs as providers (docs/65) ─────────────

/**
 * Providers whose "key" is an agent CLI the person signed in to with their own
 * plan: cmd runs that binary in its default home and never touches a credential.
 */
export const AI_CLI_PROVIDERS = {
  "claude-code": {
    kind: "cli",
    title: "Claude Code",
    /** What it is in copy: "your Claude plan". */
    plan: "Claude plan",
    models: "Claude",
    command: "claude",
    /** The command that signs in, for copy. */
    login: "claude login",
    enabled: "ai.claudeCode.enabled",
    /** The smart tier's model (an alias the CLI takes); the fast tier is `fast`. */
    model: "ai.claudeCode.model",
    fast: "haiku",
  },
  codex: {
    kind: "cli",
    title: "Codex",
    plan: "ChatGPT plan",
    models: "GPT",
    command: "codex",
    login: "codex login",
    enabled: "ai.codex.enabled",
    model: "ai.codex.model",
    fast: "gpt-5.6-luna",
  },
  "gemini-cli": {
    kind: "cli",
    title: "Gemini CLI",
    plan: "Gemini plan",
    models: "Gemini",
    command: "gemini",
    login: "gemini",
    enabled: "ai.geminiCli.enabled",
    model: "ai.geminiCli.model",
    fast: "flash",
  },
} as const;
export type AiCliProvider = keyof typeof AI_CLI_PROVIDERS;
export const AI_CLI_PROVIDER_IDS = Object.keys(AI_CLI_PROVIDERS) as AiCliProvider[];
/** Any provider a call can run on. */
export type AiAnyProvider = AiProvider | AiCliProvider;

export function isAiCliProvider(p: string): p is AiCliProvider {
  return Object.hasOwn(AI_CLI_PROVIDERS, p);
}

/** A plan's limit, from the CLI's rate limit event or its "limit reached" message. */
export interface AiPlanLimit {
  /** When it lifts, ms; absent when the CLI didn't say. */
  resetsAt?: number;
  /** Which window: "five_hour" (the session limit), "seven_day" (weekly), as the CLI names it. */
  window?: string;
  /** What the CLI said, for the log and a tooltip. */
  message: string;
}

export interface AiPlanStatus {
  /**
   * missing: the CLI isn't installed. signedOut: installed, not signed in to a plan
   * (or with an API key). off: ready, the switch is off. ready: serves its purposes.
   * limited: the plan's limit is reached (until `limit.resetsAt`). error: checking failed.
   */
  state: "missing" | "signedOut" | "off" | "ready" | "limited" | "error";
  /** The switch (its `enabled` setting). */
  enabled: boolean;
  /** The binary cmd runs, and its version. */
  path?: string;
  version?: string;
  /** The account it is signed in to (`claude auth status`, Gemini's account list; Codex doesn't say): an email, and the plan's name. */
  account?: string;
  plan?: string;
  error?: string;
  limit?: AiPlanLimit;
  /** How much of each limit window is used, 0–1, as the last run reported it. */
  used?: Record<string, number>;
  models: Record<AiTier, AiModelChoice>;
}

/** Which plan serves first when several are on: this one, then the others in AI_CLI_PROVIDER_IDS order. */
export function planOrder(first: string | undefined): AiCliProvider[] {
  const f = first && isAiCliProvider(first) ? first : AI_CLI_PROVIDER_IDS[0]!;
  return [f, ...AI_CLI_PROVIDER_IDS.filter((p) => p !== f)];
}

/** The plans' settings, part of SETTINGS_SCHEMA (settings.ts). */
export const AI_PLAN_SETTINGS = {
  "ai.claudeCode.enabled": {
    title: "Use my Claude plan for cmd's AI",
    type: "boolean",
    default: false,
    description: "Shares limits with your own Claude sessions.",
    details: "cmd runs your own `claude`, signed in as you in its default home (`~/.claude`), for the features below, and never reads its sign-in. A run that would bill an API key instead of your plan stops and says so.",
  },
  "ai.claudeCode.model": {
    title: "Model",
    type: "enum",
    default: "sonnet",
    options: ["sonnet", "opus"],
    labels: { sonnet: "Sonnet", opus: "Opus" },
    description: "Opus uses your limits faster. Quick tasks use Haiku.",
  },
  "ai.codex.enabled": {
    title: "Use my ChatGPT plan for cmd's AI",
    type: "boolean",
    default: false,
    description: "Shares limits with your own Codex sessions.",
    details: "cmd runs your own `codex`, signed in as you in its default home (`~/.codex`), with a read-only sandbox, no shell and only cmd's tools, and never reads its sign-in. A run that would bill an API key instead of your ChatGPT plan stops and says so.",
  },
  "ai.codex.model": {
    title: "Model",
    type: "string",
    default: "gpt-5.6-terra",
    placeholder: "gpt-5.6-terra",
    code: true,
    description: "Quick tasks use gpt-5.6-luna.",
  },
  "ai.geminiCli.enabled": {
    title: "Use my Gemini plan for cmd's AI",
    type: "boolean",
    default: false,
    description: "Shares limits with your own Gemini sessions.",
    details: "cmd runs your own `gemini`, signed in with Google as you in its default home (`~/.gemini`), with its own tools off, and never reads its sign-in. It ignores a Gemini API key or Vertex settings in the environment.",
  },
  "ai.geminiCli.model": {
    title: "Model",
    type: "enum",
    default: "pro",
    options: ["pro", "flash"],
    labels: { pro: "Pro", flash: "Flash" },
    description: "Quick tasks use Flash.",
  },
  "ai.plan.provider": {
    title: "Use first",
    type: "enum",
    default: "claude-code",
    options: ["claude-code", "codex", "gemini-cli"],
    labels: { "claude-code": "Claude", codex: "ChatGPT", "gemini-cli": "Gemini" },
    description: "The plan that serves first when several are on.",
    details: "A plan that is limited or signed out hands over to the next one that's on: Claude, then ChatGPT, then Gemini.",
  },
  "ai.plan.purposes": {
    title: "Use plans for",
    placeholder: "cockpit, magic",
    code: true,
    type: "string",
    default: "cockpit, magic",
    description: "Features that run on your plans; the rest use your key.",
    details: "Each name covers its parts too: `magic` includes `magic.lab`. Names: `cockpit`, `magic`, `operator`, `agents.summary`, `session.name`, `journal`, `notify`, `actions.describe`, `jam.change`. `*` sends everything.",
  },
  "ai.plan.fallback": {
    title: "Fall back to my API key",
    type: "boolean",
    default: false,
    description: "When no plan can serve: limit reached or signed out.",
  },
} as const satisfies Record<string, Def>;

/** Whether `purpose` is one of the plan's (ai.plan.purposes: comma-separated, each matches itself and what starts with it and a dot). */
export function planServes(purposes: string, purpose: string): boolean {
  return purposes
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .some((p) => p === "*" || purpose === p || purpose.startsWith(`${p}.`));
}

/** The plans' RPC methods, part of `Methods` (rpc.ts). */
export interface AiPlanMethods {
  /** Look for the agent CLIs again and ask whom they're signed in to (docs/65). */
  "ai.plans.check": { params: {}; result: AiStatus };
}
