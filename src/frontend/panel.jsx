import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  Heading,
  Inline,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  TextArea,
  User,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const GATE = {
  GREEN: { appearance: 'success', label: 'Gate passed' },
  AMBER: { appearance: 'moved', label: 'Needs review' },
  RED: { appearance: 'removed', label: 'Blocked' },
};

const STATE = {
  missing: { appearance: 'default', label: 'No evidence' },
  attested: { appearance: 'moved', label: 'Claimed' },
  proven: { appearance: 'success', label: 'Proven' },
  verified: { appearance: 'success', label: 'Verified' },
  failing: { appearance: 'removed', label: 'Failing' },
  rejected: { appearance: 'removed', label: 'Rejected' },
};

const TRUST = { output: 'command output', attested: 'claim only' };

const VIA = { mcp: 'via MCP agent', rovo: 'via Rovo', agent: 'via agent', panel: 'in panel', workflow: 'workflow' };
const viaLabel = (v) => VIA[v] || v;

const rowStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.150',
});

const ago = (t) => {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(t).toISOString().slice(0, 10);
};

function Criterion({ c, busy, onVerify, onReject }) {
  const [showOutput, setShowOutput] = useState(false);
  const st = STATE[c.state];
  const e = c.latest;
  return (
    <Box xcss={rowStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={st.appearance} isBold={c.state !== 'missing'} maxWidth={140}>
            {st.label}
          </Lozenge>
          <Strong>{c.id}</Strong>
          <Text>{c.text}</Text>
        </Inline>
        {e && (
          <Stack space="space.050">
            <Text size="small">
              {e.kind} · {TRUST[e.trust]}
              {e.commitSha ? ` · commit ${e.commitSha.slice(0, 8)}` : ''} · {viaLabel(e.via)} · {ago(e.createdAt)}
              {c.evidenceCount > 1 ? ` · ${c.evidenceCount} submissions` : ''}
            </Text>
            <Text>{e.summary}</Text>
            {e.reviewState === 'rejected' && (
              <SectionMessage appearance="error" title="Rejected">
                <Text>{e.reviewReason}</Text>
              </SectionMessage>
            )}
            {e.reviewState === 'verified' && (
              <Inline space="space.050" alignBlock="center">
                <Text size="small">Verified by</Text>
                <User accountId={e.reviewedBy} />
              </Inline>
            )}
            {showOutput && e.output && <CodeBlock text={e.output} language="text" showLineNumbers={false} />}
            <Inline space="space.100">
              {e.output && (
                <Button appearance="subtle" spacing="compact" onClick={() => setShowOutput(!showOutput)}>
                  {showOutput ? 'Hide output' : 'Show output'}
                </Button>
              )}
              {e.reviewState !== 'verified' && (
                <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => onVerify(e.id)}>
                  Verify
                </Button>
              )}
              {e.reviewState !== 'rejected' && (
                <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => onReject(c, e)}>
                  Reject
                </Button>
              )}
            </Inline>
          </Stack>
        )}
      </Stack>
    </Box>
  );
}

function ReasonModal({ title, help, confirm, appearance, onClose, onSubmit }) {
  const [reason, setReason] = useState('');
  return (
    <Modal onClose={onClose}>
      <ModalHeader>
        <ModalTitle>{title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.100">
          <Text>{help}</Text>
          <TextArea onChange={(ev) => setReason(ev.target.value)} placeholder="Reason" />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <Button appearance={appearance} isDisabled={reason.trim().length < 5} onClick={() => onSubmit(reason.trim())}>
          {confirm}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(null);
  const [overriding, setOverriding] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const modalOpen = useRef(false);
  modalOpen.current = !!rejecting || overriding;

  const apply = (r) => {
    if (r.ok) {
      setData(r.data);
      setError(null);
    } else setError(r.error);
  };

  const load = async () => apply(await invoke('getState'));

  useEffect(() => {
    load();
    // Agents submit evidence from outside Jira, so refresh while the panel is open.
    const t = setInterval(() => {
      if (!modalOpen.current) load();
    }, 8000);
    return () => clearInterval(t);
  }, []);

  const act = async (name, payload) => {
    setBusy(true);
    try {
      apply(await invoke(name, payload));
    } finally {
      setBusy(false);
    }
  };

  if (!data && !error) return <Spinner label="Loading DoneGate" />;
  if (!data) return <SectionMessage appearance="error" title="DoneGate"><Text>{error}</Text></SectionMessage>;

  const v = data.verdict;
  const gate = GATE[v.status];
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={v.overridden ? 'inprogress' : gate.appearance} isBold maxWidth={200}>
            {v.overridden ? 'Overridden' : gate.label}
          </Lozenge>
          <Text>
            {v.satisfied}/{v.total} proven · rev {data.revision}
          </Text>
        </Inline>
        <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={load}>
          Refresh
        </Button>
      </Inline>
      <ProgressBar value={v.total ? v.satisfied / v.total : 0} appearance={v.status === 'GREEN' ? 'success' : 'default'} />
      {!v.passes && ((v.blocking || []).length > 0 || (v.needsReview || []).length > 0) && (
        <Text size="small">
          {[
            (v.blocking || []).length ? `Still open: ${v.blocking.join(', ')}` : '',
            (v.needsReview || []).length ? `Waiting for your review: ${v.needsReview.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      )}
      {error && (
        <SectionMessage appearance="warning">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {v.noIssueCriteria && (
        <SectionMessage appearance="warning" title="No acceptance criteria">
          <Text>Add an "Acceptance criteria" heading with a bullet list (or a checklist) to the description. DoneGate reads it from there.</Text>
        </SectionMessage>
      )}
      {v.overridden && (
        <SectionMessage appearance="information" title="Gate overridden">
          <Text>{v.override.reason}</Text>
          <Inline space="space.050" alignBlock="center">
            <Text size="small">by</Text>
            <User accountId={v.override.by} />
          </Inline>
        </SectionMessage>
      )}
      {v.staleEvidence > 0 && (
        <Text size="small">{v.staleEvidence} earlier submissions are stale because the acceptance criteria changed.</Text>
      )}
      {data.criteria.map((c) => (
        <Criterion
          key={c.id}
          c={c}
          busy={busy}
          onVerify={(id) => act('review', { evidenceId: id, decision: 'verified' })}
          onReject={(crit, e) => setRejecting({ crit, e })}
        />
      ))}
      <Inline space="space.100">
        {!v.passes && (
          <Button appearance="subtle" isDisabled={busy} onClick={() => setOverriding(true)}>
            Override gate
          </Button>
        )}
        {v.overridden && (
          <Button appearance="subtle" isDisabled={busy} onClick={() => act('clearOverride')}>
            Clear override
          </Button>
        )}
        <Button appearance="subtle" onClick={() => setShowAudit(!showAudit)}>
          {showAudit ? 'Hide activity' : 'Activity'}
        </Button>
      </Inline>
      {showAudit && (
        <Stack space="space.050">
          <Heading size="xsmall">Activity</Heading>
          {data.audit.map((a) => (
            <Text key={a.id} size="small">
              {ago(a.at)} · {a.event} · {viaLabel(a.via)}
              {a.detail ? ` · ${a.detail}` : ''}
            </Text>
          ))}
        </Stack>
      )}
      <ModalTransition>
        {rejecting && (
          <ReasonModal
            title={`Reject evidence for ${rejecting.crit.id}`}
            help="The agent will see this reason the next time it reads the work contract, so say what is missing."
            confirm="Reject"
            appearance="danger"
            onClose={() => setRejecting(null)}
            onSubmit={(reason) => {
              const id = rejecting.e.id;
              setRejecting(null);
              act('review', { evidenceId: id, decision: 'rejected', reason });
            }}
          />
        )}
        {overriding && (
          <ReasonModal
            title="Override the gate"
            help="Lets this issue move to Done without full evidence. Project admins only. The reason is kept in the activity log, and the override ends if the acceptance criteria change."
            confirm="Override"
            appearance="warning"
            onClose={() => setOverriding(false)}
            onSubmit={(reason) => {
              setOverriding(false);
              act('override', { reason });
            }}
          />
        )}
      </ModalTransition>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
