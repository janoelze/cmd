# @cmd/api: the public surface

<!-- Written by `pnpm api-report` from packages/api/src; checked by packages/api/test/api-report.test.ts. Don't edit by hand. -->

Everything a plugin can import, per entry: each export with its kind and signature, each member (sorted by name), and when it came (`@since`). An export's polarity says who makes its values: `out` cmd (adding a member is an addition), `in` the plugin (adding a required member breaks plugins), `in/out` both. `{…}`: an inline object type, its members below it; `(name)` is a parameter's, `(return)` the return value's.

Within a major version the API only grows: an addition needs a minor bump of API_VERSION (packages/api/src/version.ts), anything else a major. See DEVELOPMENT.md, "The plugin API".

API_VERSION 1.0.0

## @cmd/api

```ts
const API_VERSION: string  // out, since 1.0.0
const APP_EVENTS: readonly AppEventType[]  // out, since 1.0.0
interface Agent  // out, since 1.0.0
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
type AgentId = string  // in/out, since 1.0.0
type AgentState = "starting" | "working" | "idle" | "needs_input" | "done" | "exited" | "failed"  // out, since 1.0.0
type AppEventType = keyof AppEvents  // in/out, since 1.0.0
interface AppEvents  // out, since 1.0.0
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
interface Caller  // out, since 1.0.0
  from: "view" | "cli"  // since 1.0.0
  workspace?: WorkspaceId  // since 1.0.0
type Change<T, Id = string> = { type: "updated"; value: T; } | { type: "removed"; id: Id; }  // out, since 1.0.0
interface Disposable  // in/out, since 1.0.0
  dispose(): void  // since 1.0.0
type Json = string | number | boolean | null | Json[] | { [key: string]: Json; }  // in/out, since 1.0.0
type Listen<T> = (listener: (e: T) => void) => Disposable  // out, since 1.0.0
interface Log  // out, since 1.0.0
  debug(message: string, ...extra: unknown[]): void  // since 1.0.0
  error(message: string, ...extra: unknown[]): void  // since 1.0.0
  info(message: string, ...extra: unknown[]): void  // since 1.0.0
  warn(message: string, ...extra: unknown[]): void  // since 1.0.0
type OpenOptions = ({ kind: string; input?: Record<string, Json>; } | { path: string; } | { url: string; }) & { workspace?: WorkspaceId; }  // in, since 1.0.0
type OpenTarget = { type: "path"; path: string; isDir: boolean; ext: string; } | { type: "url"; url: string; scheme: string; }  // out, since 1.0.0
interface Plugin<C = PluginContext>  // in/out, since 1.0.0
  activate(cmd: C): void | Promise<void>  // since 1.0.0
  deactivate?(): void | Promise<void>  // since 1.0.0
interface PluginContext  // out, since 1.0.0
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
    getApp<T extends Json = Json>(key: string): Promise<T>  // since 1.0.0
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
interface Terminal  // out, since 1.0.0
  agent: AgentId | null  // since 1.0.0
  cwd: string  // since 1.0.0
  exitCode: number | null  // since 1.0.0
  foreground: string  // since 1.0.0
  id: TerminalId  // since 1.0.0
  title: string  // since 1.0.0
  workspace: WorkspaceId  // since 1.0.0
type TerminalId = string  // in/out, since 1.0.0
interface Window  // out, since 1.0.0
  id: WindowId  // since 1.0.0
  kind: string  // since 1.0.0
  state: Record<string, Json>  // since 1.0.0
  title: string  // since 1.0.0
  workspace: WorkspaceId  // since 1.0.0
type WindowId = string  // in/out, since 1.0.0
interface WindowTypeProvider<S extends Record<string, Json> = Record<string, Json>>  // in, since 1.0.0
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
interface Workspace  // out, since 1.0.0
  branch: string | null  // since 1.0.0
  home: boolean  // since 1.0.0
  id: WorkspaceId  // since 1.0.0
  name: string  // since 1.0.0
  open: boolean  // since 1.0.0
  root: string  // since 1.0.0
type WorkspaceId = string  // in/out, since 1.0.0
function definePlugin(plugin: Plugin): Plugin  // out, since 1.0.0
```

## @cmd/api/view

```ts
re-export API_VERSION from "@cmd/api"
re-export Agent from "@cmd/api"
re-export AgentId from "@cmd/api"
re-export AgentState from "@cmd/api"
re-export Change from "@cmd/api"
interface Command  // in, since 1.0.0
  checked?(c: CommandContext): boolean  // since 1.0.0
  run(c: CommandContext): void  // since 1.0.0
  when?(c: CommandContext): boolean  // since 1.0.0
interface CommandContext  // out, since 1.0.0
  editing: boolean  // since 1.0.0
  folder: string | undefined  // since 1.0.0
  window: Window | undefined  // since 1.0.0
  workspace: Workspace | undefined  // since 1.0.0
re-export Disposable from "@cmd/api"
re-export Json from "@cmd/api"
re-export Listen from "@cmd/api"
type MenuEntry = { label: string; run: () => void; enabled?: boolean; checked?: boolean; } | { label: string; submenu: MenuEntry[]; enabled?: boolean; } | "-"  // in, since 1.0.0
re-export OpenOptions from "@cmd/api"
type Placement = "board" | "sidebar"  // out, since 1.0.0
re-export Terminal from "@cmd/api"
re-export TerminalId from "@cmd/api"
interface ToastOptions  // in, since 1.0.0
  action?: {…}  // since 1.0.0
    label: string
    run: () => void
  duration?: number  // since 1.0.0
  tone?: "neutral" | "accent" | "success" | "warning" | "danger"  // since 1.0.0
type Unmount = Disposable | (() => void) | void  // in/out, since 1.0.0
interface ViewContext  // out, since 1.0.0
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
    getApp<T extends Json = Json>(key: string): T  // since 1.0.0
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
interface WindowDescription  // in, since 1.0.0
  icon?: string  // since 1.0.0
  kind?: string | null  // since 1.0.0
  name?: string  // since 1.0.0
  place?: string  // since 1.0.0
interface WindowHandle  // out, since 1.0.0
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
interface WindowStatus  // in, since 1.0.0
  action?: {…}  // since 1.0.0
    run: () => void
    title: string
  key?: string  // since 1.0.0
  label: string  // since 1.0.0
interface WindowViewProvider  // in, since 1.0.0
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
function defineView(view: Plugin<ViewContext>): Plugin<ViewContext>  // out, since 1.0.0
```

## @cmd/api/react

```ts
interface RpcState<T>  // out, since 1.0.0
  data: T | undefined  // since 1.0.0
  error: Error | undefined  // since 1.0.0
  loading: boolean  // since 1.0.0
  reload(): void  // since 1.0.0
interface WindowViewProps  // out, since 1.0.0
  win: WindowHandle  // since 1.0.0
function reactView(Component: ComponentType<WindowViewProps>): (container: HTMLElement, win: WindowHandle) => Unmount  // out, since 1.0.0
function useAgents(): Agent[]  // out, since 1.0.0
function useRpc<T = unknown>(method: string, params?: Json): RpcState<T>  // out, since 1.0.0
function useRpcEvent(event: string, listener: (data: Json) => void): void  // out, since 1.0.0
function useSetting<T extends Json = Json>(key: string): T  // out, since 1.0.0
function useTerminals(): Terminal[]  // out, since 1.0.0
function useView(): ViewContext  // out, since 1.0.0
function useWindow(): WindowHandle  // out, since 1.0.0
function useWindows(): Window[]  // out, since 1.0.0
function useWorkspace(): Workspace  // out, since 1.0.0
```

## @cmd/api/ui

```ts
component Badge(props: BadgeProps)  // out, since 1.0.0
interface BadgeProps  // in, since 1.0.0
  children: ReactNode  // since 1.0.0
  size?: "sm" | "md"  // since 1.0.0
  solid?: boolean  // since 1.0.0
  tip?: string  // since 1.0.0
  tone?: Tone  // since 1.0.0
component Button(props: ButtonProps)  // out, since 1.0.0
interface ButtonProps  // in, since 1.0.0
  busy?: boolean  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  pressed?: boolean  // since 1.0.0
  size?: Size  // since 1.0.0
  title?: string  // since 1.0.0
  variant?: "default" | "primary" | "danger" | "ghost"  // since 1.0.0
component Callout(props: CalloutProps)  // out, since 1.0.0
interface CalloutProps  // in, since 1.0.0
  actions?: ReactNode  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  compact?: boolean  // since 1.0.0
  icon?: IconLike | false  // since 1.0.0
  onDismiss?: () => void  // since 1.0.0
  title?: ReactNode  // since 1.0.0
  tone?: Tone  // since 1.0.0
component Checkbox(props: CheckboxProps)  // out, since 1.0.0
interface CheckboxProps  // in, since 1.0.0
  checked: boolean  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  description?: ReactNode  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  onChange: (checked: boolean) => void  // since 1.0.0
component CodeBlock(props: CodeBlockProps)  // out, since 1.0.0
interface CodeBlockProps  // in, since 1.0.0
  children: ReactNode  // since 1.0.0
  maxHeight?: number  // since 1.0.0
  tone?: "danger"  // since 1.0.0
component Dial(props: DialProps)  // out, since 1.0.0
interface DialProps  // in, since 1.0.0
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
component Dialog(props: DialogProps)  // out, since 1.0.0
interface DialogProps  // in, since 1.0.0
  actions?: ReactNode  // since 1.0.0
  children: ReactNode  // since 1.0.0
  dismissable?: boolean  // since 1.0.0
  onClose: () => void  // since 1.0.0
  open: boolean  // since 1.0.0
  title?: ReactNode  // since 1.0.0
  width?: number  // since 1.0.0
type DotState = "needs" | "unseen" | "working" | "done" | "idle" | "off" | Tone  // in, since 1.0.0
component EmptyState(props: EmptyStateProps)  // out, since 1.0.0
interface EmptyStateProps  // in, since 1.0.0
  action?: ReactNode  // since 1.0.0
  children?: ReactNode  // since 1.0.0
  compact?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  title?: ReactNode  // since 1.0.0
component Icon(props: IconProps)  // out, since 1.0.0
component IconButton(props: IconButtonProps)  // out, since 1.0.0
interface IconButtonProps  // in, since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon: IconLike  // since 1.0.0
  label: string  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  pressed?: boolean  // since 1.0.0
  shortcut?: string  // since 1.0.0
  size?: Size  // since 1.0.0
  variant?: "ghost" | "default"  // since 1.0.0
type IconLike = IconName | ReactElement  // in, since 1.0.0
type IconName = Kit.IconName  // in, since 1.0.0
interface IconProps  // in, since 1.0.0
  name: IconName  // since 1.0.0
  size?: number  // since 1.0.0
  weight?: "light" | "regular" | "bold" | "fill"  // since 1.0.0
component Inline(props: InlineProps)  // out, since 1.0.0
interface InlineProps  // in, since 1.0.0
  align?: "start" | "center" | "end" | "stretch" | "baseline"  // since 1.0.0
  children: ReactNode  // since 1.0.0
  gap?: Space  // since 1.0.0
  grow?: boolean  // since 1.0.0
  justify?: "start" | "between" | "end"  // since 1.0.0
  wrap?: boolean  // since 1.0.0
component KeyValue(props: KeyValueProps)  // out, since 1.0.0
interface KeyValueProps  // in, since 1.0.0
  items: readonly (readonly [ ReactNode, ReactNode ])[]  // since 1.0.0
  mono?: boolean  // since 1.0.0
component List(props: ListProps)  // out, since 1.0.0
interface ListProps  // in, since 1.0.0
  children: ReactNode  // since 1.0.0
  nav?: boolean  // since 1.0.0
component ListRow(props: ListRowProps)  // out, since 1.0.0
component ListRowContent(props: ListRowContentProps)  // out, since 1.0.0
interface ListRowContentProps  // in, since 1.0.0
  detail?: ReactNode  // since 1.0.0
  mono?: boolean  // since 1.0.0
  place?: ReactNode  // since 1.0.0
  title: ReactNode  // since 1.0.0
component ListRowEnd(props: ListRowEndProps)  // out, since 1.0.0
interface ListRowEndProps  // in, since 1.0.0
  children: ReactNode  // since 1.0.0
component ListRowIcon(props: ListRowIconProps)  // out, since 1.0.0
interface ListRowIconProps  // in, since 1.0.0
  icon: IconLike  // since 1.0.0
  light?: DotState  // since 1.0.0
interface ListRowProps  // in, since 1.0.0
  children: ReactNode  // since 1.0.0
  depth?: number  // since 1.0.0
  dim?: boolean  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  onContextMenu?: () => void  // since 1.0.0
  onDoubleClick?: () => void  // since 1.0.0
  selected?: boolean  // since 1.0.0
  tip?: string  // since 1.0.0
component Menu(props: MenuProps)  // out, since 1.0.0
interface MenuItem  // in, since 1.0.0
  checked?: boolean  // since 1.0.0
  danger?: boolean  // since 1.0.0
  detail?: ReactNode  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  label: ReactNode  // since 1.0.0
  onSelect: () => void  // since 1.0.0
  shortcut?: string  // since 1.0.0
interface MenuProps  // in, since 1.0.0
  anchor: RefObject<HTMLElement | null>  // since 1.0.0
  items: readonly (MenuItem | null | string)[]  // since 1.0.0
  label?: string  // since 1.0.0
  onClose: () => void  // since 1.0.0
  open: boolean  // since 1.0.0
  width?: number | "content"  // since 1.0.0
component NumberField(props: NumberFieldProps)  // out, since 1.0.0
interface NumberFieldProps  // in, since 1.0.0
  disabled?: boolean  // since 1.0.0
  label?: string  // since 1.0.0
  max?: number  // since 1.0.0
  min?: number  // since 1.0.0
  onChange: (value: number) => void  // since 1.0.0
  step?: number  // since 1.0.0
  unit?: string  // since 1.0.0
  value: number  // since 1.0.0
  width?: number  // since 1.0.0
type Option<T extends string> = T | { value: T; label?: ReactNode; icon?: IconLike; disabled?: boolean; }  // in, since 1.0.0
component Progress(props: ProgressProps)  // out, since 1.0.0
interface ProgressProps  // in, since 1.0.0
  label?: string  // since 1.0.0
  tone?: Tone  // since 1.0.0
  value?: number  // since 1.0.0
  width?: number | string  // since 1.0.0
component SearchField(props: SearchFieldProps)  // out, since 1.0.0
interface SearchFieldProps  // in, since 1.0.0
  autoFocus?: boolean  // since 1.0.0
  fill?: boolean  // since 1.0.0
  onChange: (value: string) => void  // since 1.0.0
  placeholder?: string  // since 1.0.0
  size?: Size  // since 1.0.0
  status?: ReactNode  // since 1.0.0
  value: string  // since 1.0.0
  width?: number | string  // since 1.0.0
component Segmented<T extends string>(props: SegmentedProps<T>)  // out, since 1.0.0
interface SegmentedProps<T extends string>  // in, since 1.0.0
  fill?: boolean  // since 1.0.0
  label?: string  // since 1.0.0
  onChange: (value: T) => void  // since 1.0.0
  options: readonly Option<T>[]  // since 1.0.0
  size?: Size  // since 1.0.0
  value: T  // since 1.0.0
component Select<T extends string>(props: SelectProps<T>)  // out, since 1.0.0
interface SelectProps<T extends string>  // in, since 1.0.0
  disabled?: boolean  // since 1.0.0
  label?: string  // since 1.0.0
  onChange: (value: T) => void  // since 1.0.0
  options: readonly Option<T>[]  // since 1.0.0
  size?: Size  // since 1.0.0
  value: T  // since 1.0.0
  width?: number | string  // since 1.0.0
type Size = "sm" | "md" | "lg"  // in, since 1.0.0
type Space = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12  // in, since 1.0.0
component Spinner(props: SpinnerProps)  // out, since 1.0.0
interface SpinnerProps  // in, since 1.0.0
  label?: string  // since 1.0.0
  size?: number  // since 1.0.0
component Stack(props: StackProps)  // out, since 1.0.0
interface StackProps  // in, since 1.0.0
  align?: "start" | "center" | "end" | "stretch"  // since 1.0.0
  children: ReactNode  // since 1.0.0
  gap?: Space  // since 1.0.0
  grow?: boolean  // since 1.0.0
  pad?: Space | "inset"  // since 1.0.0
component Stat(props: StatProps)  // out, since 1.0.0
interface StatProps  // in, since 1.0.0
  delta?: ReactNode  // since 1.0.0
  deltaTone?: Tone  // since 1.0.0
  label: ReactNode  // since 1.0.0
  onSelect?: () => void  // since 1.0.0
  unit?: ReactNode  // since 1.0.0
  value: ReactNode  // since 1.0.0
component StatusDot(props: StatusDotProps)  // out, since 1.0.0
interface StatusDotProps  // in, since 1.0.0
  label?: string  // since 1.0.0
  size?: "sm" | "md"  // since 1.0.0
  state?: DotState  // since 1.0.0
component Switch(props: SwitchProps)  // out, since 1.0.0
interface SwitchProps  // in, since 1.0.0
  checked: boolean  // since 1.0.0
  disabled?: boolean  // since 1.0.0
  label: string  // since 1.0.0
  onChange: (checked: boolean) => void  // since 1.0.0
  size?: "sm" | "md"  // since 1.0.0
component Text(props: TextProps)  // out, since 1.0.0
component TextField(props: TextFieldProps)  // out, since 1.0.0
interface TextFieldProps  // in, since 1.0.0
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
interface TextProps  // in, since 1.0.0
  children: ReactNode  // since 1.0.0
  mono?: boolean  // since 1.0.0
  select?: boolean  // since 1.0.0
  size?: "2xs" | "xs" | "sm" | "md" | "base" | "lg" | "xl" | "display"  // since 1.0.0
  strong?: boolean  // since 1.0.0
  tone?: "dim" | Tone  // since 1.0.0
  truncate?: boolean  // since 1.0.0
component TimeBar(props: TimeBarProps)  // out, since 1.0.0
interface TimeBarProps  // in, since 1.0.0
  duration: number  // since 1.0.0
  label?: string  // since 1.0.0
  onSeek?: (time: number) => void  // since 1.0.0
  playing?: boolean  // since 1.0.0
  rate?: number  // since 1.0.0
  time: number  // since 1.0.0
interface ToastOptions  // in, since 1.0.0
  action?: {…}  // since 1.0.0
    label: string
    run: () => void
  duration?: number  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  tone?: Tone  // since 1.0.0
type Tone = "neutral" | "accent" | "success" | "warning" | "danger"  // in, since 1.0.0
component Toolbar(props: ToolbarProps)  // out, since 1.0.0
component ToolbarButton(props: ToolbarButtonProps)  // out, since 1.0.0
interface ToolbarButtonProps  // in, since 1.0.0
  disabled?: boolean  // since 1.0.0
  icon?: IconLike  // since 1.0.0
  label: string  // since 1.0.0
  onClick?: () => void  // since 1.0.0
  pressed?: boolean  // since 1.0.0
  shortcut?: string  // since 1.0.0
  showLabel?: boolean  // since 1.0.0
  tip?: string  // since 1.0.0
  tone?: "accent" | "danger" | "needs"  // since 1.0.0
interface ToolbarProps  // in, since 1.0.0
  children: ReactNode  // since 1.0.0
  edge?: "top" | "bottom" | "none"  // since 1.0.0
  label?: string  // since 1.0.0
component ToolbarSegmented<T extends string>(props: ToolbarSegmentedProps<T>)  // out, since 1.0.0
interface ToolbarSegmentedProps<T extends string>  // in, since 1.0.0
  label: string  // since 1.0.0
  onChange: (value: T) => void  // since 1.0.0
  options: readonly { value: T; label: string; icon?: IconName; }[]  // since 1.0.0
  value: T  // since 1.0.0
component ToolbarSpacer(props: Record<string, never>)  // out, since 1.0.0
component View(props: ViewProps)  // out, since 1.0.0
interface ViewProps  // in, since 1.0.0
  children?: ReactNode  // since 1.0.0
  footer?: ReactNode  // since 1.0.0
  inset?: boolean  // since 1.0.0
  scroll?: boolean  // since 1.0.0
  state?: ViewState | null  // since 1.0.0
  toolbar?: ReactNode  // since 1.0.0
type ViewState = { kind: "loading"; title?: ReactNode; } | { kind: "empty"; icon?: IconName; title: ReactNode; text?: ReactNode; action?: ReactNode; } | { kind: "noResults"; title?: ReactNode; text?: ReactNode; action?: ReactNode; } | { kind: "error"; title: ReactNode; text?: ReactNode; action?: ReactNode; }  // in, since 1.0.0
component WindowToolbar(props: WindowToolbarProps)  // out, since 1.0.0
interface WindowToolbarProps  // in, since 1.0.0
  bottom?: boolean  // since 1.0.0
  children: ReactNode  // since 1.0.0
  label?: string  // since 1.0.0
const toast: (message: ReactNode, options?: ToastOptions) => number  // out, since 1.0.0
```

## @cmd/api/tokens

```ts
const TOKENS: {…}  // out, since 1.0.0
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
type Token = keyof typeof TOKENS  // in, since 1.0.0
function token(name: Token): string  // out, since 1.0.0
```
