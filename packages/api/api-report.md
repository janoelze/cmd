# @cmd/api: the public surface

<!-- Written by `pnpm api-report` from packages/api/src; checked by packages/api/test/api-report.test.ts. Don't edit by hand. -->

Everything a plugin can import, per entry: each export with its kind and signature, each member (sorted by name), and when it came (`@since`). `{…}`: an inline object type, its members below it; `(name)` is a parameter's, `(return)` the return value's.

Within a major version the API only grows: a report that only gains lines needs a higher API_VERSION (packages/api/src/version.ts), one that loses or changes a line a new major. See DEVELOPMENT.md, "The plugin API".

API_VERSION 1.0.0

## @cmd/api

```ts
const API_VERSION: string  // since 1.0.0
const APP_EVENTS: readonly AppEventType[]  // since 1.0.0
const APP_SETTINGS: readonly (keyof AppSettings)[]  // since 1.0.0
interface Agent  // since 1.0.0
  cwd: string  // since 1.0.0
  id: AgentId  // since 1.0.0
  kind: string  // since 1.0.0
  lastMessage: string | null  // since 1.0.0
  name: string | null  // since 1.0.0
  parent: AgentId | null  // since 1.0.0
  since: number  // since 1.0.0
  state: AgentState  // since 1.0.0
  terminal: TerminalId | null  // since 1.0.0
  workspace: WorkspaceId  // since 1.0.0
type AgentId = string  // since 1.0.0
type AgentState = "starting" | "working" | "idle" | "needs_input" | "done" | "exited" | "failed"  // since 1.0.0
type AppEventType = keyof AppEvents  // since 1.0.0
interface AppEvents  // since 1.0.0
  "agent.started": {…}  // since 1.0.0
    agent: Agent
  "agent.stopped": {…}  // since 1.0.0
    agent: Agent
  "agent.waiting": {…}  // since 1.0.0
    agent: Agent
  "command.finished": {…}  // since 1.0.0
    command: string | null
    cwd: string
    endedAt: number
    exitCode: number | null
    startedAt: number
    terminal: TerminalId
  "window.closed": {…}  // since 1.0.0
    id: WindowId
    kind: string
    workspace: WorkspaceId
  "window.opened": {…}  // since 1.0.0
    window: Window
  "workspace.changed": {…}  // since 1.0.0
    workspace: Workspace
interface AppSettings  // since 1.0.0
  "font.code": string  // since 1.0.0
  "font.codeSize": number  // since 1.0.0
  "font.text": string  // since 1.0.0
  "font.textSize": number  // since 1.0.0
  "theme.appearance": "auto" | "dark" | "light"  // since 1.0.0
  "theme.dark": string  // since 1.0.0
  "theme.light": string  // since 1.0.0
interface Caller  // since 1.0.0
  from: "view" | "cli" | "core"  // since 1.0.0
type Change<T, Id = string> = { type: "updated"; value: T; } | { type: "removed"; id: Id; }  // since 1.0.0
interface Disposable  // since 1.0.0
  dispose(): void  // since 1.0.0
type Json = string | number | boolean | null | Json[] | { [key: string]: Json; }  // since 1.0.0
type Listen<T> = (listener: (e: T) => void) => Disposable  // since 1.0.0
interface Log  // since 1.0.0
  debug(message: string, ...extra: unknown[]): void  // since 1.0.0
  error(message: string, ...extra: unknown[]): void  // since 1.0.0
  info(message: string, ...extra: unknown[]): void  // since 1.0.0
  warn(message: string, ...extra: unknown[]): void  // since 1.0.0
type OpenOptions = ({ kind: string; input?: Record<string, Json>; } | { path: string; } | { url: string; }) & { workspace?: WorkspaceId; }  // since 1.0.0
type OpenTarget = { type: "path"; path: string; isDir: boolean; ext: string; } | { type: "url"; url: string; scheme: string; }  // since 1.0.0
interface Plugin<C = PluginContext>  // since 1.0.0
  activate(cmd: C): void | Promise<void>  // since 1.0.0
  deactivate?(): void | Promise<void>  // since 1.0.0
interface PluginContext  // since 1.0.0
  readonly agents: {…}  // since 1.0.0
    list(): Promise<Agent[]>  // since 1.0.0
    onDidChange: Listen<Change<Agent, AgentId>>  // since 1.0.0
    send(id: AgentId, text: string, options?: {…}): Promise<void>  // since 1.0.0
      (options): {…}
        submit?: boolean
    start(options: {…}): Promise<Agent>  // since 1.0.0
      (options): {…}
        cwd?: string
        kind: string
        name?: string
        prompt?: string
        workspace?: WorkspaceId
  readonly api: {…}  // since 1.0.0
    has(member: string): boolean
    readonly version: string
  readonly commands: {…}  // since 1.0.0
    execute(id: string, ...args: Json[]): Promise<unknown>  // since 1.0.0
    register(name: string, handler: (...args: Json[]) => unknown): Disposable  // since 1.0.0
  readonly events: {…}  // since 1.0.0
    on<E extends AppEventType>(type: E, listener: (e: AppEvents[E]) => void): Disposable  // since 1.0.0
  readonly log: Log  // since 1.0.0
  readonly notifications: {…}  // since 1.0.0
    notify(options: {…}): Promise<void>  // since 1.0.0
      (options): {…}
        alarm?: boolean
        body: string
        title: string
        window?: WindowId
  readonly plugin: {…}  // since 1.0.0
    readonly id: string
    readonly path: string
    readonly version: string
  readonly rpc: {…}  // since 1.0.0
    emit(event: string, data?: Json): void  // since 1.0.0
    handle(method: string, handler: (params: Json, caller: Caller) => unknown): Disposable  // since 1.0.0
  readonly settings: {…}  // since 1.0.0
    get<T extends Json = Json>(key: string): Promise<T>  // since 1.0.0
    getApp<K extends keyof AppSettings>(key: K): Promise<AppSettings[K]>  // since 1.0.0
    onDidChange(key: string, listener: (value: Json) => void): Disposable  // since 1.0.0
  readonly storage: {…}  // since 1.0.0
    delete(key: string): Promise<void>  // since 1.0.0
    get<T extends Json = Json>(key: string): Promise<T | undefined>  // since 1.0.0
    keys(): Promise<string[]>  // since 1.0.0
    readonly secrets: {…}  // since 1.0.0
      delete(key: string): Promise<void>  // since 1.0.0
      get(key: string): Promise<string | undefined>  // since 1.0.0
      set(key: string, value: string): Promise<void>  // since 1.0.0
    set(key: string, value: Json): Promise<void>  // since 1.0.0
  readonly subscriptions: Disposable[]  // since 1.0.0
  readonly terminals: {…}  // since 1.0.0
    list(): Promise<Terminal[]>  // since 1.0.0
    onDidChange: Listen<Change<Terminal, TerminalId>>  // since 1.0.0
    open(options?: {…}): Promise<Terminal>  // since 1.0.0
      (options): {…}
        command?: string
        cwd?: string
        workspace?: WorkspaceId
    read(id: TerminalId, options?: {…}): Promise<string>  // since 1.0.0
      (options): {…}
        lines?: number
    type(id: TerminalId, text: string): Promise<void>  // since 1.0.0
  readonly windows: {…}  // since 1.0.0
    close(id: WindowId): Promise<void>  // since 1.0.0
    get(id: WindowId): Promise<Window | undefined>  // since 1.0.0
    list(): Promise<Window[]>  // since 1.0.0
    onDidChange: Listen<Change<Window, WindowId>>  // since 1.0.0
    open(options: OpenOptions): Promise<Window>  // since 1.0.0
    registerType<S extends Record<string, Json>>(name: string, provider: WindowTypeProvider<S>): Disposable  // since 1.0.0
    update(id: WindowId, patch: Record<string, Json>): Promise<Window>  // since 1.0.0
  readonly workspaces: {…}  // since 1.0.0
    current(): Promise<Workspace>  // since 1.0.0
    list(): Promise<Workspace[]>  // since 1.0.0
    onDidChange: Listen<Change<Workspace, WorkspaceId>>  // since 1.0.0
interface Terminal  // since 1.0.0
  agent: AgentId | null  // since 1.0.0
  cwd: string  // since 1.0.0
  exitCode: number | null  // since 1.0.0
  foreground: string  // since 1.0.0
  id: TerminalId  // since 1.0.0
  title: string  // since 1.0.0
  workspace: WorkspaceId  // since 1.0.0
type TerminalId = string  // since 1.0.0
const WINDOW_KINDS: readonly WindowKind[]  // since 1.0.0
interface Window  // since 1.0.0
  id: WindowId  // since 1.0.0
  kind: string  // since 1.0.0
  state: Record<string, Json>  // since 1.0.0
  title: string  // since 1.0.0
  workspace: WorkspaceId  // since 1.0.0
type WindowId = string  // since 1.0.0
type WindowKind = "terminal" | "browser" | "files" | "text"  // since 1.0.0
interface WindowTypeProvider<S extends Record<string, Json> = Record<string, Json>>  // since 1.0.0
  create(input: Record<string, Json>): {…}  // since 1.0.0
    (return): {…}
      state: S
      title: string
  fromTarget?(target: OpenTarget): Record<string, Json>  // since 1.0.0
  remoteState?(state: S): Record<string, Json>  // since 1.0.0
  update?(state: S, patch: Record<string, Json>): {…}  // since 1.0.0
    (return): {…}
      state: S
      title?: string
interface Workspace  // since 1.0.0
  branch: string | null  // since 1.0.0
  home: boolean  // since 1.0.0
  id: WorkspaceId  // since 1.0.0
  name: string  // since 1.0.0
  open: boolean  // since 1.0.0
  root: string  // since 1.0.0
type WorkspaceId = string  // since 1.0.0
function definePlugin(plugin: Plugin): Plugin  // since 1.0.0
```

## @cmd/api/view

```ts
re-export API_VERSION from "@cmd/api"
re-export Agent from "@cmd/api"
re-export AgentId from "@cmd/api"
re-export AgentState from "@cmd/api"
re-export Change from "@cmd/api"
interface Command  // since 1.0.0
  checked?(c: CommandContext): boolean  // since 1.0.0
  run(c: CommandContext): void  // since 1.0.0
  when?(c: CommandContext): boolean  // since 1.0.0
interface CommandContext  // since 1.0.0
  editing: boolean  // since 1.0.0
  folder: string | undefined  // since 1.0.0
  window: Window | undefined  // since 1.0.0
  workspace: Workspace | undefined  // since 1.0.0
re-export Disposable from "@cmd/api"
re-export Json from "@cmd/api"
re-export Listen from "@cmd/api"
type MenuEntry = { label: string; run: () => void; enabled?: boolean; checked?: boolean; } | { label: string; submenu: MenuEntry[]; enabled?: boolean; } | "-"  // since 1.0.0
re-export OpenOptions from "@cmd/api"
type Placement = "board" | "sidebar"  // since 1.0.0
re-export Terminal from "@cmd/api"
re-export TerminalId from "@cmd/api"
interface ToastOptions  // since 1.0.0
  action?: {…}  // since 1.0.0
    label: string
    run: () => void
  duration?: number  // since 1.0.0
  tone?: "neutral" | "accent" | "success" | "warning" | "danger"  // since 1.0.0
type Unmount = Disposable | (() => void) | void  // since 1.0.0
interface ViewContext  // since 1.0.0
  readonly agents: {…}  // since 1.0.0
    get(id: AgentId): Agent | undefined  // since 1.0.0
    list(): Agent[]  // since 1.0.0
    onDidChange: Listen<Agent[]>  // since 1.0.0
  readonly api: {…}  // since 1.0.0
    has(member: string): boolean
    readonly version: string
  readonly commands: {…}  // since 1.0.0
    register(name: string, command: Command): Disposable  // since 1.0.0
  readonly plugin: {…}  // since 1.0.0
    readonly id: string
    readonly version: string
  readonly rpc: {…}  // since 1.0.0
    call<T = unknown>(method: string, params?: Json): Promise<T>  // since 1.0.0
    on(event: string, listener: (data: Json) => void): Disposable  // since 1.0.0
  readonly settings: {…}  // since 1.0.0
    get<T extends Json = Json>(key: string): T  // since 1.0.0
    getApp<K extends keyof AppSettings>(key: K): AppSettings[K]  // since 1.0.0
    onDidChange(key: string, listener: (value: Json) => void): Disposable  // since 1.0.0
  readonly subscriptions: Disposable[]  // since 1.0.0
  readonly terminals: {…}  // since 1.0.0
    list(): Terminal[]  // since 1.0.0
    onDidChange: Listen<Terminal[]>  // since 1.0.0
  readonly ui: {…}  // since 1.0.0
    toast(message: string, options?: ToastOptions): void  // since 1.0.0
  readonly windows: {…}  // since 1.0.0
    close(id: WindowId): Promise<void>  // since 1.0.0
    list(): Window[]  // since 1.0.0
    onDidChange: Listen<Window[]>  // since 1.0.0
    open(options: OpenOptions): Promise<Window>  // since 1.0.0
    registerView(name: string, provider: WindowViewProvider): Disposable  // since 1.0.0
    select(id: WindowId): void  // since 1.0.0
    setState(id: WindowId, patch: Record<string, Json>): Promise<void>  // since 1.0.0
    setStatus(id: WindowId, status: WindowStatus | null): void  // since 1.0.0
  readonly workspaces: {…}  // since 1.0.0
    current(): Workspace  // since 1.0.0
    list(): Workspace[]  // since 1.0.0
    onDidChange: Listen<Workspace>  // since 1.0.0
re-export Window from "@cmd/api"
interface WindowDescription  // since 1.0.0
  icon?: string  // since 1.0.0
  kind?: string | null  // since 1.0.0
  name?: string  // since 1.0.0
  place?: string  // since 1.0.0
interface WindowHandle  // since 1.0.0
  readonly context: ViewContext  // since 1.0.0
  readonly focused: boolean  // since 1.0.0
  readonly id: WindowId  // since 1.0.0
  readonly kind: string  // since 1.0.0
  onDidChange: Listen<WindowHandle>  // since 1.0.0
  readonly placement: Placement  // since 1.0.0
  setState(patch: Record<string, Json>): Promise<void>  // since 1.0.0
  setStatus(status: WindowStatus | null): void  // since 1.0.0
  readonly state: Record<string, Json>  // since 1.0.0
  readonly title: string  // since 1.0.0
re-export WindowId from "@cmd/api"
interface WindowStatus  // since 1.0.0
  action?: {…}  // since 1.0.0
    run: () => void
    title: string
  key?: string  // since 1.0.0
  label: string  // since 1.0.0
interface WindowViewProvider  // since 1.0.0
  actions?(win: Window): MenuEntry[]  // since 1.0.0
  describe?(win: Window): WindowDescription  // since 1.0.0
  menu?(win: Window): MenuEntry[]  // since 1.0.0
  mount(container: HTMLElement, win: WindowHandle): Unmount  // since 1.0.0
  titleMenu?(win: Window): {…}  // since 1.0.0
    (return): {…}
      entries: MenuEntry[]
      label: string
re-export Workspace from "@cmd/api"
re-export WorkspaceId from "@cmd/api"
function defineView(view: Plugin<ViewContext>): Plugin<ViewContext>  // since 1.0.0
```

## @cmd/api/react

```ts
interface RpcState<T>  // since 1.0.0
  data: T | undefined  // since 1.0.0
  error: Error | undefined  // since 1.0.0
  loading: boolean  // since 1.0.0
  reload(): void  // since 1.0.0
interface WindowViewProps  // since 1.0.0
  win: WindowHandle  // since 1.0.0
function reactView(Component: ComponentType<WindowViewProps>): (container: HTMLElement, win: WindowHandle) => Unmount  // since 1.0.0
function useAgents(): Agent[]  // since 1.0.0
function useRpc<T = unknown>(method: string, params?: Json): RpcState<T>  // since 1.0.0
function useRpcEvent(event: string, listener: (data: Json) => void): void  // since 1.0.0
function useSetting<T extends Json = Json>(key: string): T  // since 1.0.0
function useTerminals(): Terminal[]  // since 1.0.0
function useView(): ViewContext  // since 1.0.0
function useWindow(): WindowHandle  // since 1.0.0
function useWindows(): Window[]  // since 1.0.0
function useWorkspace(): Workspace  // since 1.0.0
```

## @cmd/api/ui

```ts
component Badge(props: BadgeProps)  // since 1.0.0
interface BadgeProps  // since 1.0.0
  children: ReactNode  // since 1.0.0
  size?: "sm" | "md"  // since 1.0.0
  solid?: boolean  // since 1.0.0
  tip?: string  // since 1.0.0
  tone?: Tone  // since 1.0.0
component Button(props: ButtonProps)  // since 1.0.0
interface ButtonProps  // since 1.0.0
  busy?: boolean  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  pressed?: boolean  // since 1.0.0
  size?: Size  // since 1.0.0
  title?: string  // since 1.0.0
  variant?: "default" | "primary" | "danger" | "ghost"  // since 1.0.0
component Callout(props: CalloutProps)  // since 1.0.0
interface CalloutProps  // since 1.0.0
  actions?: ReactNode  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  compact?: boolean  // since 1.0.0
  icon?: IconLike | false  // since 1.0.0
  onDismiss?: () => void  // since 1.0.0
  title?: ReactNode  // since 1.0.0
  tone?: Tone  // since 1.0.0
component Checkbox(props: CheckboxProps)  // since 1.0.0
interface CheckboxProps  // since 1.0.0
  checked: boolean  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  description?: ReactNode  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  onChange: (checked: boolean) => void  // since 1.0.0
component CodeBlock(props: CodeBlockProps)  // since 1.0.0
interface CodeBlockProps  // since 1.0.0
  children: ReactNode  // since 1.0.0
  maxHeight?: number  // since 1.0.0
  tone?: "danger"  // since 1.0.0
component Dial(props: DialProps)  // since 1.0.0
interface DialProps  // since 1.0.0
  caption?: ReactNode  // since 1.0.0
  edit?: {…}  // since 1.0.0
    onCancel: () => void
    onChange: (text: string) => void
    onCommit: () => void
    text: string
  label: string  // since 1.0.0
  onEdit?: () => void  // since 1.0.0
  progress: number  // since 1.0.0
  tone?: "accent" | "needs" | "dim"  // since 1.0.0
  value: string  // since 1.0.0
component Dialog(props: DialogProps)  // since 1.0.0
interface DialogProps  // since 1.0.0
  actions?: ReactNode  // since 1.0.0
  children: ReactNode  // since 1.0.0
  dismissable?: boolean  // since 1.0.0
  onClose: () => void  // since 1.0.0
  open: boolean  // since 1.0.0
  title?: ReactNode  // since 1.0.0
  width?: number  // since 1.0.0
type DotState = "needs" | "unseen" | "working" | "done" | "idle" | "off" | Tone  // since 1.0.0
component EmptyState(props: EmptyStateProps)  // since 1.0.0
interface EmptyStateProps  // since 1.0.0
  action?: ReactNode  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  compact?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  title?: ReactNode  // since 1.0.0
component Icon(props: IconProps)  // since 1.0.0
component IconButton(props: IconButtonProps)  // since 1.0.0
interface IconButtonProps  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon: IconLike  // since 1.0.0
  label: string  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  pressed?: boolean  // since 1.0.0
  shortcut?: string  // since 1.0.0
  size?: Size  // since 1.0.0
  variant?: "ghost" | "default"  // since 1.0.0
type IconLike = IconName | ReactElement  // since 1.0.0
type IconName = "acorn" | "address-book" | "address-book-tabs" | "air-traffic-control" | "airplane" | "airplane-in-flight" | "airplane-landing" | "airplane-takeoff" | "airplane-taxiing" | "airplane-tilt" | "airplay" | "alarm" | "alien" | "align-bottom" | "align-bottom-simple" | "align-center-horizontal" | "align-center-horizontal-simple" | "align-center-vertical" | "align-center-vertical-simple" | "align-left" | "align-left-simple" | "align-right" | "align-right-simple" | "align-top" | "align-top-simple" | "amazon-logo" | "ambulance" | "anchor" | "anchor-simple" | "android-logo" | "angle" | "angular-logo" | "aperture" | "app-store-logo" | "app-window" | "apple-logo" | "apple-podcasts-logo" | "approximate-equals" | "archive" | "armchair" | "arrow-arc-left" | "arrow-arc-right" | "arrow-bend-double-up-left" | "arrow-bend-double-up-right" | "arrow-bend-down-left" | "arrow-bend-down-right" | "arrow-bend-left-down" | "arrow-bend-left-up" | "arrow-bend-right-down" | "arrow-bend-right-up" | "arrow-bend-up-left" | "arrow-bend-up-right" | "arrow-circle-down" | "arrow-circle-down-left" | "arrow-circle-down-right" | "arrow-circle-left" | "arrow-circle-right" | "arrow-circle-up" | "arrow-circle-up-left" | "arrow-circle-up-right" | "arrow-clockwise" | "arrow-counter-clockwise" | "arrow-down" | "arrow-down-left" | "arrow-down-right" | "arrow-elbow-down-left" | "arrow-elbow-down-right" | "arrow-elbow-left" | "arrow-elbow-left-down" | "arrow-elbow-left-up" | "arrow-elbow-right" | "arrow-elbow-right-down" | "arrow-elbow-right-up" | "arrow-elbow-up-left" | "arrow-elbow-up-right" | "arrow-fat-down" | "arrow-fat-left" | "arrow-fat-line-down" | "arrow-fat-line-left" | "arrow-fat-line-right" | "arrow-fat-line-up" | "arrow-fat-lines-down" | "arrow-fat-lines-left" | "arrow-fat-lines-right" | "arrow-fat-lines-up" | "arrow-fat-right" | "arrow-fat-up" | "arrow-left" | "arrow-line-down" | "arrow-line-down-left" | "arrow-line-down-right" | "arrow-line-left" | "arrow-line-right" | "arrow-line-up" | "arrow-line-up-left" | "arrow-line-up-right" | "arrow-right" | "arrow-square-down" | "arrow-square-down-left" | "arrow-square-down-right" | "arrow-square-in" | "arrow-square-left" | "arrow-square-out" | "arrow-square-right" | "arrow-square-up" | "arrow-square-up-left" | "arrow-square-up-right" | "arrow-u-down-left" | "arrow-u-down-right" | "arrow-u-left-down" | "arrow-u-left-up" | "arrow-u-right-down" | "arrow-u-right-up" | "arrow-u-up-left" | "arrow-u-up-right" | "arrow-up" | "arrow-up-left" | "arrow-up-right" | "arrows-clockwise" | "arrows-counter-clockwise" | "arrows-down-up" | "arrows-horizontal" | "arrows-in" | "arrows-in-cardinal" | "arrows-in-line-horizontal" | "arrows-in-line-vertical" | "arrows-in-simple" | "arrows-left-right" | "arrows-merge" | "arrows-out" | "arrows-out-cardinal" | "arrows-out-line-horizontal" | "arrows-out-line-vertical" | "arrows-out-simple" | "arrows-split" | "arrows-vertical" | "article" | "article-medium" | "article-ny-times" | "asclepius" | "asterisk" | "asterisk-simple" | "at" | "atom" | "avocado" | "axe" | "baby" | "baby-carriage" | "backpack" | "backspace" | "bag" | "bag-simple" | "balloon" | "bandaids" | "bank" | "barbell" | "barcode" | "barn" | "barricade" | "baseball" | "baseball-cap" | "baseball-helmet" | "basket" | "basketball" | "bathtub" | "battery-charging" | "battery-charging-vertical" | "battery-empty" | "battery-full" | "battery-high" | "battery-low" | "battery-medium" | "battery-plus" | "battery-plus-vertical" | "battery-vertical-empty" | "battery-vertical-full" | "battery-vertical-high" | "battery-vertical-low" | "battery-vertical-medium" | "battery-warning" | "battery-warning-vertical" | "beach-ball" | "beanie" | "bed" | "beer-bottle" | "beer-stein" | "behance-logo" | "bell" | "bell-ringing" | "bell-simple" | "bell-simple-ringing" | "bell-simple-slash" | "bell-simple-z" | "bell-slash" | "bell-z" | "belt" | "bezier-curve" | "bicycle" | "binary" | "binoculars" | "biohazard" | "bird" | "blueprint" | "bluetooth" | "bluetooth-connected" | "bluetooth-slash" | "bluetooth-x" | "boat" | "bomb" | "bone" | "book" | "book-bookmark" | "book-open" | "book-open-text" | "book-open-user" | "bookmark" | "bookmark-simple" | "bookmarks" | "bookmarks-simple" | "books" | "boot" | "boules" | "bounding-box" | "bowl-food" | "bowl-steam" | "bowling-ball" | "box-arrow-down" | "box-arrow-up" | "boxing-glove" | "brackets-angle" | "brackets-curly" | "brackets-round" | "brackets-square" | "brain" | "brandy" | "bread" | "bridge" | "briefcase" | "briefcase-metal" | "broadcast" | "broom" | "browser" | "browsers" | "bug" | "bug-beetle" | "bug-droid" | "building" | "building-apartment" | "building-office" | "buildings" | "bulldozer" | "bus" | "butterfly" | "cable-car" | "cactus" | "cake" | "calculator" | "calendar" | "calendar-blank" | "calendar-check" | "calendar-dot" | "calendar-dots" | "calendar-heart" | "calendar-minus" | "calendar-plus" | "calendar-slash" | "calendar-star" | "calendar-x" | "call-bell" | "camera" | "camera-plus" | "camera-rotate" | "camera-slash" | "campfire" | "car" | "car-battery" | "car-profile" | "car-simple" | "cardholder" | "cards" | "cards-three" | "caret-circle-double-down" | "caret-circle-double-left" | "caret-circle-double-right" | "caret-circle-double-up" | "caret-circle-down" | "caret-circle-left" | "caret-circle-right" | "caret-circle-up" | "caret-circle-up-down" | "caret-double-down" | "caret-double-left" | "caret-double-right" | "caret-double-up" | "caret-down" | "caret-left" | "caret-line-down" | "caret-line-left" | "caret-line-right" | "caret-line-up" | "caret-right" | "caret-up" | "caret-up-down" | "carrot" | "cash-register" | "cassette-tape" | "castle-turret" | "cat" | "cell-signal-full" | "cell-signal-high" | "cell-signal-low" | "cell-signal-medium" | "cell-signal-none" | "cell-signal-slash" | "cell-signal-x" | "cell-tower" | "certificate" | "chair" | "chalkboard" | "chalkboard-simple" | "chalkboard-teacher" | "champagne" | "charging-station" | "chart-bar" | "chart-bar-horizontal" | "chart-donut" | "chart-line" | "chart-line-down" | "chart-line-up" | "chart-pie" | "chart-pie-slice" | "chart-polar" | "chart-scatter" | "chat" | "chat-centered" | "chat-centered-dots" | "chat-centered-slash" | "chat-centered-text" | "chat-circle" | "chat-circle-dots" | "chat-circle-slash" | "chat-circle-text" | "chat-dots" | "chat-slash" | "chat-teardrop" | "chat-teardrop-dots" | "chat-teardrop-slash" | "chat-teardrop-text" | "chat-text" | "chats" | "chats-circle" | "chats-teardrop" | "check" | "check-circle" | "check-fat" | "check-square" | "check-square-offset" | "checkerboard" | "checks" | "cheers" | "cheese" | "chef-hat" | "cherries" | "church" | "cigarette" | "cigarette-slash" | "circle" | "circle-dashed" | "circle-half" | "circle-half-tilt" | "circle-notch" | "circles-four" | "circles-three" | "circles-three-plus" | "circuitry" | "city" | "clipboard" | "clipboard-text" | "clock" | "clock-afternoon" | "clock-clockwise" | "clock-countdown" | "clock-counter-clockwise" | "clock-user" | "closed-captioning" | "cloud" | "cloud-arrow-down" | "cloud-arrow-up" | "cloud-check" | "cloud-fog" | "cloud-lightning" | "cloud-moon" | "cloud-rain" | "cloud-slash" | "cloud-snow" | "cloud-sun" | "cloud-warning" | "cloud-x" | "clover" | "club" | "coat-hanger" | "coda-logo" | "code" | "code-block" | "code-simple" | "codepen-logo" | "codesandbox-logo" | "coffee" | "coffee-bean" | "coin" | "coin-vertical" | "coins" | "columns" | "columns-plus-left" | "columns-plus-right" | "command" | "compass" | "compass-rose" | "compass-tool" | "computer-tower" | "confetti" | "contactless-payment" | "control" | "cookie" | "cooking-pot" | "copy" | "copy-simple" | "copyleft" | "copyright" | "corners-in" | "corners-out" | "couch" | "court-basketball" | "cow" | "cowboy-hat" | "cpu" | "crane" | "crane-tower" | "credit-card" | "cricket" | "crop" | "cross" | "crosshair" | "crosshair-simple" | "crown" | "crown-cross" | "crown-simple" | "cube" | "cube-focus" | "cube-transparent" | "currency-btc" | "currency-circle-dollar" | "currency-cny" | "currency-dollar" | "currency-dollar-simple" | "currency-eth" | "currency-eur" | "currency-gbp" | "currency-inr" | "currency-jpy" | "currency-krw" | "currency-kzt" | "currency-ngn" | "currency-rub" | "cursor" | "cursor-click" | "cursor-text" | "cylinder" | "database" | "desk" | "desktop" | "desktop-tower" | "detective" | "dev-to-logo" | "device-mobile" | "device-mobile-camera" | "device-mobile-slash" | "device-mobile-speaker" | "device-rotate" | "device-tablet" | "device-tablet-camera" | "device-tablet-speaker" | "devices" | "diamond" | "diamonds-four" | "dice-five" | "dice-four" | "dice-one" | "dice-six" | "dice-three" | "dice-two" | "disc" | "disco-ball" | "discord-logo" | "divide" | "dna" | "dog" | "door" | "door-open" | "dot" | "dot-outline" | "dots-nine" | "dots-six" | "dots-six-vertical" | "dots-three" | "dots-three-circle" | "dots-three-circle-vertical" | "dots-three-outline" | "dots-three-outline-vertical" | "dots-three-vertical" | "download" | "download-simple" | "dress" | "dresser" | "dribbble-logo" | "drone" | "drop" | "drop-half" | "drop-half-bottom" | "drop-simple" | "drop-slash" | "dropbox-logo" | "ear" | "ear-slash" | "egg" | "egg-crack" | "eject" | "eject-simple" | "elevator" | "empty" | "engine" | "envelope" | "envelope-open" | "envelope-simple" | "envelope-simple-open" | "equalizer" | "equals" | "eraser" | "escalator-down" | "escalator-up" | "exam" | "exclamation-mark" | "exclude" | "exclude-square" | "export" | "eye" | "eye-closed" | "eye-slash" | "eyedropper" | "eyedropper-sample" | "eyeglasses" | "eyes" | "face-mask" | "facebook-logo" | "factory" | "faders" | "faders-horizontal" | "fallout-shelter" | "fan" | "farm" | "fast-forward" | "fast-forward-circle" | "feather" | "fediverse-logo" | "figma-logo" | "file" | "file-archive" | "file-arrow-down" | "file-arrow-up" | "file-audio" | "file-c" | "file-c-sharp" | "file-cloud" | "file-code" | "file-cpp" | "file-css" | "file-csv" | "file-dashed" | "file-doc" | "file-html" | "file-image" | "file-ini" | "file-jpg" | "file-js" | "file-jsx" | "file-lock" | "file-magnifying-glass" | "file-md" | "file-minus" | "file-pdf" | "file-plus" | "file-png" | "file-ppt" | "file-py" | "file-rs" | "file-sql" | "file-svg" | "file-text" | "file-ts" | "file-tsx" | "file-txt" | "file-video" | "file-vue" | "file-x" | "file-xls" | "file-zip" | "files" | "film-reel" | "film-script" | "film-slate" | "film-strip" | "fingerprint" | "fingerprint-simple" | "finn-the-human" | "fire" | "fire-extinguisher" | "fire-simple" | "fire-truck" | "first-aid" | "first-aid-kit" | "fish" | "fish-simple" | "flag" | "flag-banner" | "flag-banner-fold" | "flag-checkered" | "flag-pennant" | "flame" | "flashlight" | "flask" | "flip-horizontal" | "flip-vertical" | "floppy-disk" | "floppy-disk-back" | "flow-arrow" | "flower" | "flower-lotus" | "flower-tulip" | "flying-saucer" | "folder" | "folder-dashed" | "folder-lock" | "folder-minus" | "folder-open" | "folder-plus" | "folder-simple" | "folder-simple-dashed" | "folder-simple-lock" | "folder-simple-minus" | "folder-simple-plus" | "folder-simple-star" | "folder-simple-user" | "folder-star" | "folder-user" | "folders" | "football" | "football-helmet" | "footprints" | "fork-knife" | "four-k" | "frame-corners" | "framer-logo" | "function" | "funnel" | "funnel-simple" | "funnel-simple-x" | "funnel-x" | "game-controller" | "garage" | "gas-can" | "gas-pump" | "gauge" | "gavel" | "gear" | "gear-fine" | "gear-six" | "gender-female" | "gender-intersex" | "gender-male" | "gender-neuter" | "gender-nonbinary" | "gender-transgender" | "ghost" | "gif" | "gift" | "git-branch" | "git-commit" | "git-diff" | "git-fork" | "git-merge" | "git-pull-request" | "github-logo" | "gitlab-logo" | "gitlab-logo-simple" | "globe" | "globe-hemisphere-east" | "globe-hemisphere-west" | "globe-simple" | "globe-simple-x" | "globe-stand" | "globe-x" | "goggles" | "golf" | "goodreads-logo" | "google-cardboard-logo" | "google-chrome-logo" | "google-drive-logo" | "google-logo" | "google-photos-logo" | "google-play-logo" | "google-podcasts-logo" | "gps" | "gps-fix" | "gps-slash" | "gradient" | "graduation-cap" | "grains" | "grains-slash" | "graph" | "graphics-card" | "greater-than" | "greater-than-or-equal" | "grid-four" | "grid-nine" | "guitar" | "hair-dryer" | "hamburger" | "hammer" | "hand" | "hand-arrow-down" | "hand-arrow-up" | "hand-coins" | "hand-deposit" | "hand-eye" | "hand-fist" | "hand-grabbing" | "hand-heart" | "hand-palm" | "hand-peace" | "hand-pointing" | "hand-soap" | "hand-swipe-left" | "hand-swipe-right" | "hand-tap" | "hand-waving" | "hand-withdraw" | "handbag" | "handbag-simple" | "hands-clapping" | "hands-praying" | "handshake" | "hard-drive" | "hard-drives" | "hard-hat" | "hash" | "hash-straight" | "head-circuit" | "headlights" | "headphones" | "headset" | "heart" | "heart-break" | "heart-half" | "heart-straight" | "heart-straight-break" | "heartbeat" | "hexagon" | "high-definition" | "high-heel" | "highlighter" | "highlighter-circle" | "hockey" | "hoodie" | "horse" | "hospital" | "hourglass" | "hourglass-high" | "hourglass-low" | "hourglass-medium" | "hourglass-simple" | "hourglass-simple-high" | "hourglass-simple-low" | "hourglass-simple-medium" | "house" | "house-line" | "house-simple" | "hurricane" | "ice-cream" | "identification-badge" | "identification-card" | "image" | "image-broken" | "image-square" | "images" | "images-square" | "infinity" | "info" | "instagram-logo" | "intersect" | "intersect-square" | "intersect-three" | "intersection" | "invoice" | "island" | "jar" | "jar-label" | "jeep" | "joystick" | "kanban" | "key" | "key-return" | "keyboard" | "keyhole" | "knife" | "ladder" | "ladder-simple" | "lamp" | "lamp-pendant" | "laptop" | "lasso" | "lastfm-logo" | "layout" | "leaf" | "lectern" | "lego" | "lego-smiley" | "less-than" | "less-than-or-equal" | "letter-circle-h" | "letter-circle-p" | "letter-circle-v" | "lifebuoy" | "lightbulb" | "lightbulb-filament" | "lighthouse" | "lightning" | "lightning-a" | "lightning-slash" | "line-segment" | "line-segments" | "line-vertical" | "link" | "link-break" | "link-simple" | "link-simple-break" | "link-simple-horizontal" | "link-simple-horizontal-break" | "linkedin-logo" | "linktree-logo" | "linux-logo" | "list" | "list-bullets" | "list-checks" | "list-dashes" | "list-heart" | "list-magnifying-glass" | "list-numbers" | "list-plus" | "list-star" | "lock" | "lock-key" | "lock-key-open" | "lock-laminated" | "lock-laminated-open" | "lock-open" | "lock-simple" | "lock-simple-open" | "lockers" | "log" | "magic-wand" | "magnet" | "magnet-straight" | "magnifying-glass" | "magnifying-glass-minus" | "magnifying-glass-plus" | "mailbox" | "map-pin" | "map-pin-area" | "map-pin-line" | "map-pin-plus" | "map-pin-simple" | "map-pin-simple-area" | "map-pin-simple-line" | "map-trifold" | "markdown-logo" | "marker-circle" | "martini" | "mask-happy" | "mask-sad" | "mastodon-logo" | "math-operations" | "matrix-logo" | "medal" | "medal-military" | "medium-logo" | "megaphone" | "megaphone-simple" | "member-of" | "memory" | "messenger-logo" | "meta-logo" | "meteor" | "metronome" | "microphone" | "microphone-slash" | "microphone-stage" | "microscope" | "microsoft-excel-logo" | "microsoft-outlook-logo" | "microsoft-powerpoint-logo" | "microsoft-teams-logo" | "microsoft-word-logo" | "minus" | "minus-circle" | "minus-square" | "money" | "money-wavy" | "monitor" | "monitor-arrow-up" | "monitor-play" | "moon" | "moon-stars" | "moped" | "moped-front" | "mosque" | "motorcycle" | "mountains" | "mouse" | "mouse-left-click" | "mouse-middle-click" | "mouse-right-click" | "mouse-scroll" | "mouse-simple" | "music-note" | "music-note-simple" | "music-notes" | "music-notes-minus" | "music-notes-plus" | "music-notes-simple" | "navigation-arrow" | "needle" | "network" | "network-slash" | "network-x" | "newspaper" | "newspaper-clipping" | "not-equals" | "not-member-of" | "not-subset-of" | "not-superset-of" | "notches" | "note" | "note-blank" | "note-pencil" | "notebook" | "notepad" | "notification" | "notion-logo" | "nuclear-plant" | "number-circle-eight" | "number-circle-five" | "number-circle-four" | "number-circle-nine" | "number-circle-one" | "number-circle-seven" | "number-circle-six" | "number-circle-three" | "number-circle-two" | "number-circle-zero" | "number-eight" | "number-five" | "number-four" | "number-nine" | "number-one" | "number-seven" | "number-six" | "number-square-eight" | "number-square-five" | "number-square-four" | "number-square-nine" | "number-square-one" | "number-square-seven" | "number-square-six" | "number-square-three" | "number-square-two" | "number-square-zero" | "number-three" | "number-two" | "number-zero" | "numpad" | "nut" | "ny-times-logo" | "octagon" | "office-chair" | "onigiri" | "open-ai-logo" | "option" | "orange" | "orange-slice" | "oven" | "package" | "paint-brush" | "paint-brush-broad" | "paint-brush-household" | "paint-bucket" | "paint-roller" | "palette" | "panorama" | "pants" | "paper-plane" | "paper-plane-right" | "paper-plane-tilt" | "paperclip" | "paperclip-horizontal" | "parachute" | "paragraph" | "parallelogram" | "park" | "password" | "path" | "patreon-logo" | "pause" | "pause-circle" | "paw-print" | "paypal-logo" | "peace" | "pen" | "pen-nib" | "pen-nib-straight" | "pencil" | "pencil-circle" | "pencil-line" | "pencil-ruler" | "pencil-simple" | "pencil-simple-line" | "pencil-simple-slash" | "pencil-slash" | "pentagon" | "pentagram" | "pepper" | "percent" | "person" | "person-arms-spread" | "person-simple" | "person-simple-bike" | "person-simple-circle" | "person-simple-hike" | "person-simple-run" | "person-simple-ski" | "person-simple-snowboard" | "person-simple-swim" | "person-simple-tai-chi" | "person-simple-throw" | "person-simple-walk" | "perspective" | "phone" | "phone-call" | "phone-disconnect" | "phone-incoming" | "phone-list" | "phone-outgoing" | "phone-pause" | "phone-plus" | "phone-slash" | "phone-transfer" | "phone-x" | "phosphor-logo" | "pi" | "piano-keys" | "picnic-table" | "picture-in-picture" | "piggy-bank" | "pill" | "ping-pong" | "pint-glass" | "pinterest-logo" | "pinwheel" | "pipe" | "pipe-wrench" | "pix-logo" | "pizza" | "placeholder" | "planet" | "plant" | "play" | "play-circle" | "play-pause" | "playlist" | "plug" | "plug-charging" | "plugs" | "plugs-connected" | "plus" | "plus-circle" | "plus-minus" | "plus-square" | "poker-chip" | "police-car" | "polygon" | "popcorn" | "popsicle" | "potted-plant" | "power" | "prescription" | "presentation" | "presentation-chart" | "printer" | "prohibit" | "prohibit-inset" | "projector-screen" | "projector-screen-chart" | "pulse" | "push-pin" | "push-pin-simple" | "push-pin-simple-slash" | "push-pin-slash" | "puzzle-piece" | "qr-code" | "question" | "question-mark" | "queue" | "quotes" | "rabbit" | "racquet" | "radical" | "radio" | "radio-button" | "radioactive" | "rainbow" | "rainbow-cloud" | "ranking" | "read-cv-logo" | "receipt" | "receipt-x" | "record" | "rectangle" | "rectangle-dashed" | "recycle" | "reddit-logo" | "repeat" | "repeat-once" | "replit-logo" | "resize" | "rewind" | "rewind-circle" | "road-horizon" | "robot" | "rocket" | "rocket-launch" | "rows" | "rows-plus-bottom" | "rows-plus-top" | "rss" | "rss-simple" | "rug" | "ruler" | "sailboat" | "scales" | "scan" | "scan-smiley" | "scissors" | "scooter" | "screencast" | "screwdriver" | "scribble" | "scribble-loop" | "scroll" | "seal" | "seal-check" | "seal-percent" | "seal-question" | "seal-warning" | "seat" | "seatbelt" | "security-camera" | "selection" | "selection-all" | "selection-background" | "selection-foreground" | "selection-inverse" | "selection-plus" | "selection-slash" | "shapes" | "share" | "share-fat" | "share-network" | "shield" | "shield-check" | "shield-checkered" | "shield-chevron" | "shield-plus" | "shield-slash" | "shield-star" | "shield-warning" | "shipping-container" | "shirt-folded" | "shooting-star" | "shopping-bag" | "shopping-bag-open" | "shopping-cart" | "shopping-cart-simple" | "shovel" | "shower" | "shrimp" | "shuffle" | "shuffle-angular" | "shuffle-simple" | "sidebar" | "sidebar-simple" | "sigma" | "sign-in" | "sign-out" | "signature" | "signpost" | "sim-card" | "siren" | "sketch-logo" | "skip-back" | "skip-back-circle" | "skip-forward" | "skip-forward-circle" | "skull" | "skype-logo" | "slack-logo" | "sliders" | "sliders-horizontal" | "slideshow" | "smiley" | "smiley-angry" | "smiley-blank" | "smiley-meh" | "smiley-melting" | "smiley-nervous" | "smiley-sad" | "smiley-sticker" | "smiley-wink" | "smiley-x-eyes" | "snapchat-logo" | "sneaker" | "sneaker-move" | "snowflake" | "soccer-ball" | "sock" | "solar-panel" | "solar-roof" | "sort-ascending" | "sort-descending" | "soundcloud-logo" | "spade" | "sparkle" | "speaker-hifi" | "speaker-high" | "speaker-low" | "speaker-none" | "speaker-simple-high" | "speaker-simple-low" | "speaker-simple-none" | "speaker-simple-slash" | "speaker-simple-x" | "speaker-slash" | "speaker-x" | "speedometer" | "sphere" | "spinner" | "spinner-ball" | "spinner-gap" | "spiral" | "split-horizontal" | "split-vertical" | "spotify-logo" | "spray-bottle" | "square" | "square-half" | "square-half-bottom" | "square-logo" | "square-split-horizontal" | "square-split-vertical" | "squares-four" | "stack" | "stack-minus" | "stack-overflow-logo" | "stack-plus" | "stack-simple" | "stairs" | "stamp" | "standard-definition" | "star" | "star-and-crescent" | "star-four" | "star-half" | "star-of-david" | "steam-logo" | "steering-wheel" | "steps" | "stethoscope" | "sticker" | "stool" | "stop" | "stop-circle" | "storefront" | "strategy" | "stripe-logo" | "student" | "subset-of" | "subset-proper-of" | "subtitles" | "subtitles-slash" | "subtract" | "subtract-square" | "subway" | "suitcase" | "suitcase-rolling" | "suitcase-simple" | "sun" | "sun-dim" | "sun-horizon" | "sunglasses" | "superset-of" | "superset-proper-of" | "swap" | "swatches" | "swimming-pool" | "sword" | "synagogue" | "syringe" | "t-shirt" | "table" | "tabs" | "tag" | "tag-chevron" | "tag-simple" | "target" | "taxi" | "tea-bag" | "telegram-logo" | "television" | "television-simple" | "tennis-ball" | "tent" | "terminal" | "terminal-window" | "test-tube" | "text-a-underline" | "text-aa" | "text-align-center" | "text-align-justify" | "text-align-left" | "text-align-right" | "text-b" | "text-columns" | "text-h" | "text-h-five" | "text-h-four" | "text-h-one" | "text-h-six" | "text-h-three" | "text-h-two" | "text-indent" | "text-italic" | "text-outdent" | "text-strikethrough" | "text-subscript" | "text-superscript" | "text-t" | "text-t-slash" | "text-underline" | "textbox" | "thermometer" | "thermometer-cold" | "thermometer-hot" | "thermometer-simple" | "threads-logo" | "three-d" | "thumbs-down" | "thumbs-up" | "ticket" | "tidal-logo" | "tiktok-logo" | "tilde" | "timer" | "tip-jar" | "tipi" | "tire" | "toggle-left" | "toggle-right" | "toilet" | "toilet-paper" | "toolbox" | "tooth" | "tornado" | "tote" | "tote-simple" | "towel" | "tractor" | "trademark" | "trademark-registered" | "traffic-cone" | "traffic-sign" | "traffic-signal" | "train" | "train-regional" | "train-simple" | "tram" | "translate" | "trash" | "trash-simple" | "tray" | "tray-arrow-down" | "tray-arrow-up" | "treasure-chest" | "tree" | "tree-evergreen" | "tree-palm" | "tree-structure" | "tree-view" | "trend-down" | "trend-up" | "triangle" | "triangle-dashed" | "trolley" | "trolley-suitcase" | "trophy" | "truck" | "truck-trailer" | "tumblr-logo" | "twitch-logo" | "twitter-logo" | "umbrella" | "umbrella-simple" | "union" | "unite" | "unite-square" | "upload" | "upload-simple" | "usb" | "user" | "user-check" | "user-circle" | "user-circle-check" | "user-circle-dashed" | "user-circle-gear" | "user-circle-minus" | "user-circle-plus" | "user-focus" | "user-gear" | "user-list" | "user-minus" | "user-plus" | "user-rectangle" | "user-sound" | "user-square" | "user-switch" | "users" | "users-four" | "users-three" | "van" | "vault" | "vector-three" | "vector-two" | "vibrate" | "video" | "video-camera" | "video-camera-slash" | "video-conference" | "vignette" | "vinyl-record" | "virtual-reality" | "virus" | "visor" | "voicemail" | "volleyball" | "wall" | "wallet" | "warehouse" | "warning" | "warning-circle" | "warning-diamond" | "warning-octagon" | "washing-machine" | "watch" | "wave-sawtooth" | "wave-sine" | "wave-square" | "wave-triangle" | "waveform" | "waveform-slash" | "waves" | "webcam" | "webcam-slash" | "webhooks-logo" | "wechat-logo" | "whatsapp-logo" | "wheelchair" | "wheelchair-motion" | "wifi-high" | "wifi-low" | "wifi-medium" | "wifi-none" | "wifi-slash" | "wifi-x" | "wind" | "windmill" | "windows-logo" | "wine" | "wrench" | "x" | "x-circle" | "x-logo" | "x-square" | "yarn" | "yin-yang" | "youtube-logo"  // since 1.0.0
interface IconProps  // since 1.0.0
  name: IconName  // since 1.0.0
  size?: number  // since 1.0.0
  weight?: "light" | "regular" | "bold" | "fill"  // since 1.0.0
component Inline(props: InlineProps)  // since 1.0.0
interface InlineProps  // since 1.0.0
  align?: "start" | "center" | "end" | "stretch" | "baseline"  // since 1.0.0
  children: ReactNode  // since 1.0.0
  gap?: Space  // since 1.0.0
  grow?: boolean  // since 1.0.0
  justify?: "start" | "between" | "end"  // since 1.0.0
  wrap?: boolean  // since 1.0.0
component KeyValue(props: KeyValueProps)  // since 1.0.0
interface KeyValueProps  // since 1.0.0
  items: readonly (readonly [ ReactNode, ReactNode ])[]  // since 1.0.0
  mono?: boolean  // since 1.0.0
component List(props: ListProps)  // since 1.0.0
interface ListProps  // since 1.0.0
  children: ReactNode  // since 1.0.0
  nav?: boolean  // since 1.0.0
component ListRow(props: ListRowProps)  // since 1.0.0
component ListRowContent(props: ListRowContentProps)  // since 1.0.0
interface ListRowContentProps  // since 1.0.0
  detail?: ReactNode  // since 1.0.0
  mono?: boolean  // since 1.0.0
  place?: ReactNode  // since 1.0.0
  title: ReactNode  // since 1.0.0
component ListRowEnd(props: ListRowEndProps)  // since 1.0.0
interface ListRowEndProps  // since 1.0.0
  children: ReactNode  // since 1.0.0
component ListRowIcon(props: ListRowIconProps)  // since 1.0.0
interface ListRowIconProps  // since 1.0.0
  icon: IconLike  // since 1.0.0
  light?: DotState  // since 1.0.0
interface ListRowProps  // since 1.0.0
  children: ReactNode  // since 1.0.0
  depth?: number  // since 1.0.0
  dim?: boolean  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  onContextMenu?: () => void  // since 1.0.0
  onDoubleClick?: () => void  // since 1.0.0
  selected?: boolean  // since 1.0.0
  tip?: string  // since 1.0.0
component Menu(props: MenuProps)  // since 1.0.0
interface MenuItem  // since 1.0.0
  checked?: boolean  // since 1.0.0
  danger?: boolean  // since 1.0.0
  detail?: ReactNode  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  label: ReactNode  // since 1.0.0
  onSelect: () => void  // since 1.0.0
  shortcut?: string  // since 1.0.0
interface MenuProps  // since 1.0.0
  anchor: RefObject<HTMLElement | null>  // since 1.0.0
  items: readonly (MenuItem | null | string)[]  // since 1.0.0
  label?: string  // since 1.0.0
  onClose: () => void  // since 1.0.0
  open: boolean  // since 1.0.0
  width?: number | "content"  // since 1.0.0
component NumberField(props: NumberFieldProps)  // since 1.0.0
interface NumberFieldProps  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  label?: string  // since 1.0.0
  max?: number  // since 1.0.0
  min?: number  // since 1.0.0
  onChange: (value: number) => void  // since 1.0.0
  step?: number  // since 1.0.0
  unit?: string  // since 1.0.0
  value: number  // since 1.0.0
  width?: number  // since 1.0.0
type Option<T extends string> = T | { value: T; label?: ReactNode; icon?: IconLike; disabled?: boolean; }  // since 1.0.0
component Progress(props: ProgressProps)  // since 1.0.0
interface ProgressProps  // since 1.0.0
  label?: string  // since 1.0.0
  tone?: Tone  // since 1.0.0
  value?: number  // since 1.0.0
  width?: number | string  // since 1.0.0
component SearchField(props: SearchFieldProps)  // since 1.0.0
interface SearchFieldProps  // since 1.0.0
  autoFocus?: boolean  // since 1.0.0
  fill?: boolean  // since 1.0.0
  onChange: (value: string) => void  // since 1.0.0
  placeholder?: string  // since 1.0.0
  size?: Size  // since 1.0.0
  status?: ReactNode  // since 1.0.0
  value: string  // since 1.0.0
  width?: number | string  // since 1.0.0
component Segmented<T extends string>(props: SegmentedProps<T>)  // since 1.0.0
interface SegmentedProps<T extends string>  // since 1.0.0
  fill?: boolean  // since 1.0.0
  label?: string  // since 1.0.0
  onChange: (value: T) => void  // since 1.0.0
  options: readonly Option<T>[]  // since 1.0.0
  size?: Size  // since 1.0.0
  value: T  // since 1.0.0
component Select<T extends string>(props: SelectProps<T>)  // since 1.0.0
interface SelectProps<T extends string>  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  label?: string  // since 1.0.0
  onChange: (value: T) => void  // since 1.0.0
  options: readonly Option<T>[]  // since 1.0.0
  size?: Size  // since 1.0.0
  value: T  // since 1.0.0
  width?: number | string  // since 1.0.0
type Size = "sm" | "md" | "lg"  // since 1.0.0
type Space = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12  // since 1.0.0
component Spinner(props: SpinnerProps)  // since 1.0.0
interface SpinnerProps  // since 1.0.0
  label?: string  // since 1.0.0
  size?: number  // since 1.0.0
component Stack(props: StackProps)  // since 1.0.0
interface StackProps  // since 1.0.0
  align?: "start" | "center" | "end" | "stretch"  // since 1.0.0
  children: ReactNode  // since 1.0.0
  gap?: Space  // since 1.0.0
  grow?: boolean  // since 1.0.0
  pad?: Space | "inset"  // since 1.0.0
component Stat(props: StatProps)  // since 1.0.0
interface StatProps  // since 1.0.0
  delta?: ReactNode  // since 1.0.0
  deltaTone?: Tone  // since 1.0.0
  label: ReactNode  // since 1.0.0
  onSelect?: () => void  // since 1.0.0
  unit?: ReactNode  // since 1.0.0
  value: ReactNode  // since 1.0.0
component StatusDot(props: StatusDotProps)  // since 1.0.0
interface StatusDotProps  // since 1.0.0
  label?: string  // since 1.0.0
  size?: "sm" | "md"  // since 1.0.0
  state?: DotState  // since 1.0.0
component Switch(props: SwitchProps)  // since 1.0.0
interface SwitchProps  // since 1.0.0
  checked: boolean  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  label: string  // since 1.0.0
  onChange: (checked: boolean) => void  // since 1.0.0
  size?: "sm" | "md"  // since 1.0.0
component Text(props: TextProps)  // since 1.0.0
component TextField(props: TextFieldProps)  // since 1.0.0
interface TextFieldProps  // since 1.0.0
  "aria-label"?: string  // since 1.0.0
  autoFocus?: boolean  // since 1.0.0
  code?: boolean  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  fill?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  invalid?: boolean  // since 1.0.0
  onChange?: (value: string) => void  // since 1.0.0
  onCommit?: (value: string) => void  // since 1.0.0
  placeholder?: string  // since 1.0.0
  size?: Size  // since 1.0.0
  value: string  // since 1.0.0
  width?: number | string  // since 1.0.0
interface TextProps  // since 1.0.0
  children: ReactNode  // since 1.0.0
  mono?: boolean  // since 1.0.0
  select?: boolean  // since 1.0.0
  size?: "2xs" | "xs" | "sm" | "md" | "base" | "lg" | "xl" | "display"  // since 1.0.0
  strong?: boolean  // since 1.0.0
  tone?: "dim" | Tone  // since 1.0.0
  truncate?: boolean  // since 1.0.0
component TimeBar(props: TimeBarProps)  // since 1.0.0
interface TimeBarProps  // since 1.0.0
  duration: number  // since 1.0.0
  label?: string  // since 1.0.0
  onSeek?: (time: number) => void  // since 1.0.0
  playing?: boolean  // since 1.0.0
  rate?: number  // since 1.0.0
  time: number  // since 1.0.0
interface ToastOptions  // since 1.0.0
  action?: {…}  // since 1.0.0
    label: string
    run: () => void
  duration?: number  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  tone?: Tone  // since 1.0.0
type Tone = "neutral" | "accent" | "success" | "warning" | "danger"  // since 1.0.0
component Toolbar(props: ToolbarProps)  // since 1.0.0
component ToolbarButton(props: ToolbarButtonProps)  // since 1.0.0
interface ToolbarButtonProps  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  label: string  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  pressed?: boolean  // since 1.0.0
  shortcut?: string  // since 1.0.0
  showLabel?: boolean  // since 1.0.0
  tip?: string  // since 1.0.0
  tone?: "accent" | "danger" | "needs"  // since 1.0.0
interface ToolbarProps  // since 1.0.0
  children: ReactNode  // since 1.0.0
  edge?: "top" | "bottom" | "none"  // since 1.0.0
  label?: string  // since 1.0.0
component ToolbarSegmented<T extends string>(props: ToolbarSegmentedProps<T>)  // since 1.0.0
interface ToolbarSegmentedProps<T extends string>  // since 1.0.0
  label: string  // since 1.0.0
  onChange: (value: T) => void  // since 1.0.0
  options: readonly { value: T; label: string; icon?: IconName; }[]  // since 1.0.0
  value: T  // since 1.0.0
component ToolbarSpacer(props: Record<string, never>)  // since 1.0.0
component View(props: ViewProps)  // since 1.0.0
interface ViewProps  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  footer?: ReactNode  // since 1.0.0
  inset?: boolean  // since 1.0.0
  scroll?: boolean  // since 1.0.0
  state?: ViewState | null  // since 1.0.0
  toolbar?: ReactNode  // since 1.0.0
type ViewState = { kind: "loading"; title?: ReactNode; } | { kind: "empty"; icon?: IconName; title: ReactNode; text?: ReactNode; action?: ReactNode; } | { kind: "noResults"; title?: ReactNode; text?: ReactNode; action?: ReactNode; } | { kind: "error"; title: ReactNode; text?: ReactNode; action?: ReactNode; }  // since 1.0.0
component WindowToolbar(props: WindowToolbarProps)  // since 1.0.0
interface WindowToolbarProps  // since 1.0.0
  bottom?: boolean  // since 1.0.0
  children: ReactNode  // since 1.0.0
  label?: string  // since 1.0.0
const toast: (message: ReactNode, options?: ToastOptions) => number  // since 1.0.0
```

## @cmd/api/tokens

```ts
const TOKENS: {…}  // since 1.0.0
  readonly "--accent": string
  readonly "--bg": string
  readonly "--bg-elevated": string
  readonly "--bg-hover": string
  readonly "--bg-selected": string
  readonly "--bg-sidebar": string
  readonly "--chart-1": string
  readonly "--chart-2": string
  readonly "--chart-3": string
  readonly "--chart-4": string
  readonly "--chart-5": string
  readonly "--chart-6": string
  readonly "--chart-seq-0": string
  readonly "--code-bg": string
  readonly "--control-h": string
  readonly "--control-h-sm": string
  readonly "--danger": string
  readonly "--dur": string
  readonly "--dur-fast": string
  readonly "--ease": string
  readonly "--focus-outline": string
  readonly "--font-mono": string
  readonly "--font-ui": string
  readonly "--icon": string
  readonly "--info": string
  readonly "--inset": string
  readonly "--link": string
  readonly "--on-accent": string
  readonly "--pane-edge": string
  readonly "--popover-bg": string
  readonly "--radius": string
  readonly "--radius-lg": string
  readonly "--radius-md": string
  readonly "--radius-pill": string
  readonly "--radius-sm": string
  readonly "--radius-xl": string
  readonly "--radius-xs": string
  readonly "--row-h": string
  readonly "--separator": string
  readonly "--space-0-5": string
  readonly "--space-1": string
  readonly "--space-1-5": string
  readonly "--space-10": string
  readonly "--space-12": string
  readonly "--space-2": string
  readonly "--space-3": string
  readonly "--space-4": string
  readonly "--space-5": string
  readonly "--space-6": string
  readonly "--space-8": string
  readonly "--state-done": string
  readonly "--state-idle": string
  readonly "--state-needs": string
  readonly "--state-working": string
  readonly "--success": string
  readonly "--text": string
  readonly "--text-2xs": string
  readonly "--text-base": string
  readonly "--text-dim": string
  readonly "--text-display": string
  readonly "--text-faint": string
  readonly "--text-lg": string
  readonly "--text-md": string
  readonly "--text-sm": string
  readonly "--text-xl": string
  readonly "--text-xs": string
  readonly "--warning": string
  readonly "--well": string
type Token = keyof typeof TOKENS  // since 1.0.0
function token(name: Token): string  // since 1.0.0
```
