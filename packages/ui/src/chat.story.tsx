// A conversation with an agent that acts (a model with tools): requests, answers, steps in every state,
// a step waiting for approval, a note when a turn was stopped, decisions made for the person and
// the direction they followed, and files going with a message.
import { ChatApproval, ChatAttachment, ChatAttachments, ChatComposer, ChatDecision, ChatLog, ChatMessage, ChatNote, ChatStep } from "./chat.tsx";
import { AiField } from "./ai.tsx";
import { Stack } from "./frame.tsx";
import { CodeBlock } from "./layout.tsx";

const frame = { width: 420 };

/** A turn: the request, steps as they ran (looks quiet, acts with the window they're about), the answer. */
export const Conversation = () => (
  <div style={frame}>
    <ChatLog>
      <ChatMessage from="person" copy="Run the tests and start an agent on whatever fails.">
        Run the tests and start an agent on whatever fails.
      </ChatMessage>
      <Stack gap={0}>
        <ChatStep icon="eye" title="Looking at the board" state="done" quiet time="0.1s" />
        <ChatStep icon="play" title="Running the tests" state="done" target="pnpm test" onTarget={() => {}} time="14.2s">
          <CodeBlock>{"pnpm test\n✗ 2 failed, 312 passed"}</CodeBlock>
        </ChatStep>
        <ChatStep icon="text-align-left" title="Reading the failures" state="done" quiet target="pnpm test" onTarget={() => {}} time="0.2s" />
        <ChatStep icon="user-plus" title="Starting Claude on the failing parser test" state="running" target="Claude · parser" onTarget={() => {}} />
      </Stack>
      <ChatMessage from="agent" copy="Two tests fail in `osc.test.ts`. Claude is on it in its own terminal; I'll tell you when it's done.">
        <p>
          Two tests fail in <code>osc.test.ts</code>. Claude is on it in its own terminal; I'll tell you when it's done.
        </p>
      </ChatMessage>
    </ChatLog>
  </div>
);

/** An answer with headings, lists (nested) and code, as a model writes them. */
export const Answer = () => (
  <div style={frame}>
    <ChatMessage from="agent" copy="…">
      <p>No agent turns today, only commits. What got built:</p>
      <ul>
        <li>
          <strong>Release v0.26.0 (18:13):</strong> friendlier boot text, the footer, the UI Workbench staying up.
        </li>
        <li>
          <strong>Bug-fix batches</strong> (<code>ar1-small</code>, <code>ar1-batch2</code>):
          <ul>
            <li>Agent events the app can't read are skipped.</li>
            <li>Every settings key ever shipped is locked.</li>
          </ul>
        </li>
      </ul>
      <ol>
        <li>Run the tests.</li>
        <li>Start an agent on what fails.</li>
      </ol>
    </ChatMessage>
  </div>
);

/** Every state a step can be in. */
export const Steps = () => (
  <div style={frame}>
    <Stack gap={0}>
      <ChatStep icon="eye" title="Looking at the board" state="done" quiet time="0.1s" />
      <ChatStep icon="play" title="Running the dev server" state="running" target="pnpm dev" onTarget={() => {}} />
      <ChatStep icon="keyboard" title="Typing the migration command" state="waiting" target="zsh — api" onTarget={() => {}} />
      <ChatStep icon="x-circle" title="Closing the build terminal" state="failed" target="build" time="0.0s">
        <CodeBlock tone="danger">w6 is closed: look again</CodeBlock>
      </ChatStep>
      <ChatStep icon="keyboard" title="Typing rm -rf dist" state="denied" target="zsh — api" />
    </Stack>
  </div>
);

/** A step waiting for the person: in words, exactly, and the three answers. */
export const Approval = () => (
  <div style={frame}>
    <ChatApproval title="Type in the terminal in api" exact="pnpm db:migrate --env staging  ⏎" always="commands starting “pnpm db:migrate”" onAnswer={() => {}} />
  </div>
);

/** A message to an agent: beside the answers, the longer yes for that agent (the Cockpit's shepherd grant). */
export const ApprovalWithGrant = () => (
  <div style={frame}>
    <ChatApproval title="Send a message to Claude “Parser” in cmd-tours" exact="Skip e2e shard 2 and note it in the PR." grant="Allow the Cockpit to direct Claude “Parser” until it ends" onGrant={() => {}} onAnswer={() => {}} />
  </div>
);

/** A streaming answer, and the note a stopped turn leaves. */
export const Streaming = () => (
  <div style={frame}>
    <Stack gap={3}>
      <ChatMessage from="agent" streaming>
        <p>The dev server is up on localhost:5173. Opening it next to</p>
      </ChatMessage>
      <ChatNote>Stopped.</ChatNote>
      <ChatNote tone="danger">Something went wrong: the provider is overloaded.</ChatNote>
    </Stack>
  </div>
);

/** The prompt's place under the conversation. */
export const Composer = () => (
  <div style={frame}>
    <ChatComposer>
      <AiField value="" onChange={() => {}} onSubmit={() => {}} placeholder="What should I do?" aria-label="Ask" />
    </ChatComposer>
  </div>
);

/** Decisions made for the person: direction noted, one that follows it, one extrapolated from it, one the person changed since. */
export const Decisions = () => (
  <div style={frame}>
    <Stack gap={0}>
      <ChatDecision icon="compass" title="Noted as direction: flaky e2e tests get skipped and logged" time="14:06" />
      <ChatDecision title="Told Parser: skip shard 2, note it in the PR" basis="skip flaky tests for now" target="cmd-tours › Parser" onTarget={() => {}} time="14:06" />
      <ChatDecision title="Told Docs to skip flaky.test.ts too" basis="skip flaky tests for now" extrapolated target="cmd-cockpit › Docs" onTarget={() => {}} time="14:31" />
      <ChatDecision title="Told Window to merge" basis="Docs can merge when tests pass" overruled time="14:40" />
    </Stack>
  </div>
);

/** Files going with a message: in the composer before sending (× takes one off), and under the message once sent. */
export const Attachments = () => (
  <div style={frame}>
    <Stack gap={3}>
      <ChatMessage
        from="person"
        attachments={
          <ChatAttachments>
            <ChatAttachment name="error.png" icon="image" thumb={SHOT} onOpen={() => {}} />
            <ChatAttachment name="spec.pdf" icon="file-pdf" onOpen={() => {}} />
          </ChatAttachments>
        }
      >
        This is what the parser shows; the spec says otherwise.
      </ChatMessage>
      <ChatComposer>
        <ChatAttachments>
          <ChatAttachment name="Screenshot 2026-11-26 at 14.02.11.png" icon="image" thumb={SHOT} onRemove={() => {}} />
          <ChatAttachment name="notes.md" icon="file-text" onRemove={() => {}} />
        </ChatAttachments>
        <AiField value="" onChange={() => {}} onSubmit={() => {}} placeholder="Ask, or give direction…" aria-label="Ask" />
      </ChatComposer>
      <ChatComposer dropping>
        <AiField value="" onChange={() => {}} onSubmit={() => {}} placeholder="Drop to attach" aria-label="Ask" />
      </ChatComposer>
    </Stack>
  </div>
);

/** A stand-in screenshot. */
const SHOT = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#2b3a55"/><rect x="5" y="8" width="30" height="4" fill="#e06c75"/><rect x="5" y="16" width="22" height="3" fill="#abb2bf"/><rect x="5" y="23" width="26" height="3" fill="#abb2bf"/></svg>')}`;
