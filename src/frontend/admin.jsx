import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Heading, SectionMessage, Stack, Text, TextArea } from '@forge/react';
import { invoke } from '@forge/bridge';

function Admin() {
  const [text, setText] = useState(null);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    invoke('getTeamRules').then((r) => setText((r.rules || []).join('\n')));
  }, []);

  const save = async () => {
    const r = await invoke('setTeamRules', { text });
    setMsg(r.ok ? { ok: true, t: `Saved ${r.rules.length} team rules.` } : { ok: false, t: r.error });
    if (r.ok) setText(r.rules.join('\n'));
  };

  if (text === null) return <Text>Loading…</Text>;
  return (
    <Stack space="space.200">
      <Heading size="medium">DoneGate team rules</Heading>
      <Text>
        One rule per line. Every issue's work contract gets these as T1, T2, … next to the issue's own acceptance criteria.
        Changing them changes every contract version, so earlier evidence becomes stale.
      </Text>
      <TextArea defaultValue={text} onChange={(e) => setText(e.target.value)} />
      <Button appearance="primary" onClick={save}>
        Save
      </Button>
      {msg && (
        <SectionMessage appearance={msg.ok ? 'success' : 'error'}>
          <Text>{msg.t}</Text>
        </SectionMessage>
      )}
    </Stack>
  );
}

ForgeReconciler.render(<Admin />);
