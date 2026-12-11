// Confluence byline (large modal): live lock status, restore, and lock new values to a CAPA.
import React, { useState } from 'react';
import ForgeReconciler, { Checkbox, EmptyState, Inline, LoadingButton, SectionMessage, Stack, Text, TextArea, Textfield } from '@forge/react';
import type { Lock } from '../types';
import { DriftTable, ErrorSection, Field, IssueLink, Owner, Param, Pending, Readout, Section, StatusLozenge, Table, Value, invoke, plural, useLoad } from './ui';

const App = () => {
  const { data, error, busy, run, reload } = useLoad(() => invoke('pageStatus'));
  const [keys, setKeys] = useState<string[]>([]);
  const [capaKey, setCapaKey] = useState('');
  const [rationale, setRationale] = useState('');
  const [formKey, setFormKey] = useState(0); // shortcut: inputs are uncontrolled (controlled UI Kit fields drop fast keystrokes), so remount to clear
  const [notice, setNotice] = useState<[title: string, body: string]>();
  if (!data) return <Pending error={error} retry={reload} />;

  if (!data.locks.length && !data.candidates.length)
    return (
      <EmptyState
        header="No lockable values on this page"
        description="Interlock reads 2-column parameter tables (Parameter | Value, e.g. Weld current | 185 A ± 5) and 'Label: value' lines (e.g. Wire feed speed: 7.5 m/min ± 0.3). Add one, publish, then open Interlock again."
      />
    );

  async function lock() {
    const capa = capaKey.trim().toUpperCase();
    setNotice(undefined);
    if (await run('lock', () => invoke('lockRows', { keys, capaKey: capa, rationale }))) {
      setNotice([`Locked ${plural(keys.length, 'value')} to ${capa}`, `${capa} has a comment listing them. Interlock now checks every published version of this page.`]);
      setKeys([]); // locked rows leave the candidate list
      setCapaKey('');
      setRationale('');
      setFormKey((k) => k + 1);
    }
  }

  async function restore(l: Lock) {
    setNotice(undefined);
    if (await run(l.id, () => invoke('restore', { lockId: l.id })))
      setNotice([`Restored ${l.label} to ${l.lockedRaw}`, 'Interlock published a new page version that changes only this cell. Reload the page to see it.']);
  }

  const toggle = (key: string) => setKeys((ks) => (ks.includes(key) ? ks.filter((k) => k !== key) : [...ks, key]));
  const ready = keys.length > 0 && capaKey.trim() !== '' && rationale.trim() !== '';

  return (
    <Stack space="space.300">
      <Readout statuses={data.locks.map((l) => l.live.status)} detail={`Checked live against version ${data.version} of ${data.title}.`} />
      {!!error && <ErrorSection error={error} />}
      {notice && (
        <SectionMessage appearance="success" title={notice[0]}>
          <Text>{notice[1]}</Text>
        </SectionMessage>
      )}

      {data.locks.length > 0 && (
        <Section title="Locked controls">
          <Table
            label="Locked controls"
            columns={['Parameter', 'Locked', 'On page now', 'Status', 'CAPA', 'Owner', 'Action']}
            rows={data.locks.map((l) => ({
              key: l.id,
              cells: [
                <Param lock={l} />,
                <Value raw={l.lockedRaw} />,
                <Value raw={l.live.observedRaw} />,
                <Stack space="space.050">
                  <StatusLozenge status={l.live.status} />
                  <Text size="small" color="color.text.subtle">
                    {l.live.reason}
                  </Text>
                </Stack>,
                <IssueLink issueKey={l.capaKey} />,
                <Owner lock={l} />,
                l.live.status === 'DRIFT' ? (
                  <Stack space="space.050" alignInline="start">
                    <LoadingButton appearance="primary" isLoading={busy === l.id} isDisabled={!!busy} onClick={() => restore(l)}>
                      Restore
                    </LoadingButton>
                    <Text size="small" color="color.text.subtle">
                      Rewrites only this cell and publishes a new page version
                    </Text>
                  </Stack>
                ) : l.live.status === 'MISSING' ? (
                  <Text size="small" color="color.text.subtle">
                    Row removed: re-add it to restore
                  </Text>
                ) : null,
              ],
            }))}
          />
        </Section>
      )}

      {data.locks.length > 0 && (
        <Section title="Recent drift">
          <DriftTable events={data.drift.slice(0, 5)} />
        </Section>
      )}

      {data.candidates.length > 0 && (
        <Section title="Lock values to a CAPA">
          <Text color="color.text.subtle">
            Pick the values this CAPA controls. Every publish is checked against them, and a value out of tolerance opens a Control drift issue linked to
            the CAPA.
          </Text>
          <Stack space="space.050">
            {data.candidates.map((c) => (
              <Checkbox key={c.key} label={`${c.label}: ${c.value}`} isChecked={keys.includes(c.key)} onChange={() => toggle(c.key)} />
            ))}
          </Stack>
          <Field id="capa-key" label="CAPA key">
            <Textfield key={formKey} id="capa-key" placeholder="QA-12" onChange={(e) => setCapaKey(e.target.value)} />
          </Field>
          <Field id="rationale" label="Rationale">
            <TextArea
              key={formKey}
              id="rationale"
              placeholder="Why must this value hold? e.g. below 180 A we saw cracks"
              onChange={(e) => setRationale(e.target.value)}
            />
          </Field>
          <Inline>
            <LoadingButton appearance="primary" isDisabled={!ready || !!busy} isLoading={busy === 'lock'} onClick={lock}>
              {keys.length ? `Lock ${plural(keys.length, 'value')}` : 'Lock values'}
            </LoadingButton>
          </Inline>
        </Section>
      )}
    </Stack>
  );
};

ForgeReconciler.render(<App />);
