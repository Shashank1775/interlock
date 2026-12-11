// UI Kit pieces used by 2+ screens (byline, CAPA panel, setup page).
import React, { useEffect, useState } from 'react';
import {
  Box,
  Code,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  Tag,
  Text,
  User,
  xcss,
} from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { Api, DriftEvent, Lock, Status } from '../types';

export const invoke = makeInvoke<Api>();

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Loads on mount. `run(tag, action)` replaces data with the action's result; `busy` is the running tag. Resolves true on success. */
export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: unknown; busy?: string }>({ busy: 'load' });
  const run = async (busy: string, action: () => Promise<T>) => {
    setState((s) => ({ ...s, busy, error: undefined }));
    try {
      setState({ data: await action() });
      return true;
    } catch (error) {
      setState((s) => ({ ...s, busy: undefined, error }));
      return false;
    }
  };
  const reload = () => run('load', load);
  useEffect(() => {
    reload();
  }, []);
  return { ...state, run, reload };
}

/** Shows the thrown message as is: it carries the HTTP status and the failing call. */
export const ErrorSection = ({ error, retry }: { error: unknown; retry?: () => void }) => (
  <SectionMessage
    appearance="error"
    title="Interlock request failed"
    actions={retry && <SectionMessageAction onClick={retry}>Try again</SectionMessageAction>}
  >
    <Text>{error instanceof Error ? error.message : String(error)}</Text>
  </SectionMessage>
);

/** First load: spinner, or the error with a retry. */
export const Pending = ({ error, retry }: { error?: unknown; retry: () => void }) =>
  error ? <ErrorSection error={error} retry={retry} /> : <Spinner size="large" label="Loading" />;

export const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Stack space="space.150">
    <Heading as="h3" size="small">
      {title}
    </Heading>
    {children}
  </Stack>
);

export const Field = ({ id, label, children }: { id: string; label: string; children: React.ReactNode }) => (
  <Stack space="space.050">
    <Label labelFor={id}>{label}</Label>
    {children}
  </Stack>
);

/** DynamicTable from column titles and one array of cell contents per row. */
export const Table = ({ label, columns, rows }: { label: string; columns: string[]; rows: { key: string; cells: React.ReactNode[] }[] }) => (
  <DynamicTable
    label={label}
    head={{ cells: columns.map((c) => ({ key: c, content: c })) }}
    rows={rows.map((r) => ({ key: r.key, cells: r.cells.map((content, i) => ({ key: columns[i], content })) }))}
  />
);

const STATUS = {
  OK: ['success', 'In tolerance'],
  DRIFT: ['removed', 'Drift'],
  MISSING: ['moved', 'Row removed'],
} as const;

export const StatusLozenge = ({ status }: { status: Status }) => (
  <Lozenge appearance={STATUS[status][0]}>{STATUS[status][1]}</Lozenge>
);

/** An engineering value as written on the page; undefined means the row is gone. */
export const Value = ({ raw }: { raw?: string }) =>
  raw === undefined ? (
    <Text color="color.text.subtlest">Not on page</Text>
  ) : (
    <Text>
      <Code>{raw}</Code>
    </Text>
  );

export const Param = ({ lock }: { lock: Lock }) => (
  <Stack space="space.025">
    <Text weight="semibold">{lock.label}</Text>
    {lock.rationale && (
      <Text size="small" color="color.text.subtle" maxLines={2}>
        {lock.rationale}
      </Text>
    )}
  </Stack>
);

export const Owner = ({ lock }: { lock: Lock }) => (
  <Inline space="space.075" alignBlock="center" shouldWrap>
    <User accountId={lock.ownerId} />
    {lock.ownerSource === 'teamwork-graph' && <Tag text="via Teamwork Graph" />}
  </Inline>
);

/** Root-relative, so it also reaches Jira from Confluence (same site host). */
export const IssueLink = ({ issueKey }: { issueKey: string }) => (
  <Link href={`/browse/${issueKey}`} openNewTab>
    {issueKey}
  </Link>
);

// Andon logic: quiet when every control holds, loud when one drifts. Status is the only color.
const plate = { padding: 'space.200', borderRadius: 'radius.medium', borderStyle: 'solid', borderWidth: 'border.width.selected' } as const;
const plates = {
  idle: xcss({ ...plate, borderColor: 'color.border', backgroundColor: 'elevation.surface.sunken' }),
  ok: xcss({ ...plate, borderColor: 'color.border.success', backgroundColor: 'elevation.surface.sunken' }),
  drift: xcss({ ...plate, borderColor: 'color.border.danger', backgroundColor: 'color.background.danger' }),
};

export function Readout({ statuses, detail }: { statuses: Status[]; detail: string }) {
  const off = statuses.filter((s) => s !== 'OK').length;
  const tone = !statuses.length ? 'idle' : off ? 'drift' : 'ok';
  const headline = {
    idle: 'No controls locked yet',
    ok: `${plural(statuses.length, 'control')} locked · all in tolerance`,
    drift: `${plural(off, 'control')} drifted from ${off === 1 ? 'its CAPA' : 'their CAPAs'}`,
  }[tone];
  return (
    <Box xcss={plates[tone]}>
      <Stack space="space.050">
        <Heading as="h2" size="medium">
          {headline}
        </Heading>
        <Text color="color.text.subtle">{detail}</Text>
      </Stack>
    </Box>
  );
}

export const DriftTable = ({ events }: { events: DriftEvent[] }) =>
  events.length ? (
    <Table
      label="Drift events"
      columns={['Detected', 'Parameter', 'Locked', 'Observed', 'Drift issue', 'Resolution']}
      rows={events.map((e) => ({
        key: e.id,
        cells: [
          new Date(e.detectedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
          e.label,
          <Value raw={e.lockedRaw} />,
          <Value raw={e.observedRaw} />,
          e.issueKey ? <IssueLink issueKey={e.issueKey} /> : <Text color="color.text.subtlest">Not filed</Text>,
          e.resolution ? (
            <Lozenge appearance="success">{e.resolution === 'restored' ? 'Restored' : 'Edited back'}</Lozenge>
          ) : (
            <Lozenge appearance="removed">Open</Lozenge>
          ),
        ],
      }))}
    />
  ) : (
    <Text color="color.text.subtle">No drift recorded since these values were locked.</Text>
  );
