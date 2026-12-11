// Jira issue panel on the CAPA: the values it locks on each work instruction, and their drift history.
import React from 'react';
import ForgeReconciler, { EmptyState, Heading, Inline, Link, Stack } from '@forge/react';
import { DriftTable, Owner, Param, Pending, Readout, StatusLozenge, Table, Value, invoke, plural, useLoad } from './ui';

const App = () => {
  const { data, error, reload } = useLoad(() => invoke('capaStatus'));
  if (!data) return <Pending error={error} retry={reload} />;
  if (!data.length)
    return (
      <EmptyState
        header="No values locked to this CAPA yet"
        description="Open the work instruction in Confluence, click Interlock, then Lock values."
      />
    );

  return (
    <Stack space="space.400">
      <Readout
        statuses={data.flatMap((p) => p.locks.map((l) => l.status))}
        detail={`Across ${plural(data.length, 'work instruction')}, as of each page's last published version.`}
      />
      {data.map((p) => (
        <Stack key={p.pageId} space="space.150">
          <Inline space="space.150" alignBlock="baseline" shouldWrap>
            <Heading as="h3" size="small">
              {p.title}
            </Heading>
            <Link href={p.url} openNewTab>
              Open work instruction
            </Link>
          </Inline>
          <Table
            label={`Controls on ${p.title}`}
            columns={['Parameter', 'Locked', 'Last seen', 'Status', 'Owner', 'Checked version']}
            rows={p.locks.map((l) => ({
              key: l.id,
              cells: [
                <Param lock={l} />,
                <Value raw={l.lockedRaw} />,
                <Value raw={l.observedRaw} />,
                <StatusLozenge status={l.status} />,
                <Owner lock={l} />,
                `v${l.checkedVersion}`,
              ],
            }))}
          />
          <Heading as="h4" size="xsmall">
            Drift timeline
          </Heading>
          <DriftTable events={p.drift} />
        </Stack>
      ))}
    </Stack>
  );
};

ForgeReconciler.render(<App />);
