// Confluence global page "Interlock setup": what Interlock does, Seed demo data, judge checklist.
import React, { useState } from 'react';
import ForgeReconciler, { Box, Heading, Inline, Link, List, ListItem, LoadingButton, SectionMessage, Select, Stack, Text, xcss } from '@forge/react';
import { ErrorSection, Field, IssueLink, Pending, Section, invoke, useLoad } from './ui';

const page = xcss({ maxWidth: '720px', padding: 'space.300' }); // keeps lines readable on a wide global page

const App = () => {
  const { data, error, busy, run, reload } = useLoad(() => invoke('setupInfo'));
  const [spaceId, setSpaceId] = useState<string>();
  const [projectKey, setProjectKey] = useState<string>();
  if (!data) return <Pending error={error} retry={reload} />;

  const seed = () =>
    spaceId && projectKey && run('seed', async () => ({ ...data, seeded: await invoke('seedDemo', { spaceId, projectKey }) }));
  const s = data.seeded;

  return (
    <Box xcss={page}>
      <Stack space="space.400">
        <Stack space="space.150">
          <Heading as="h1" size="large">
            Interlock setup
          </Heading>
          <Text>
            Interlock locks work-instruction values to the CAPA that set them. When a published edit moves a locked value out of tolerance, Interlock
            files a Control drift issue against the CAPA and offers a one-click restore.
          </Text>
          <List type="ordered">
            <ListItem>Lock: on a work instruction, open Interlock in the page byline and pick the values a CAPA controls, with a rationale.</ListItem>
            <ListItem>Detect: every published version is compared with the locked values, tolerance-aware. Drift opens a Jira issue linked to the CAPA and assigned to the control owner.</ListItem>
            <ListItem>Restore: one click rewrites only the drifted cell and resolves the drift.</ListItem>
          </List>
        </Stack>

        {s && (
          <SectionMessage appearance="success" title="Demo data ready">
            <Stack space="space.100">
              <Text>
                Created a weld-cell work instruction, CAPA <IssueLink issueKey={s.capaKey} /> and NCR <IssueLink issueKey={s.ncrKey} />.
              </Text>
              <List type="ordered">
                <ListItem>
                  <Text>
                    Open the{' '}
                    <Link href={s.pageUrl} openNewTab>
                      work instruction
                    </Link>
                    .
                  </Text>
                </ListItem>
                <ListItem>Click Interlock in the page byline.</ListItem>
                <ListItem>Lock Weld current and Wire feed speed to {s.capaKey}.</ListItem>
                <ListItem>Edit the page: replace the whole weld current cell with 170 A and the whole wire feed speed cell with 7.6 m/min. Publish.</ListItem>
                <ListItem>Within seconds {s.capaKey} has a linked Control drift issue for weld current; wire feed speed stays in tolerance. Open Interlock again to restore.</ListItem>
              </List>
            </Stack>
          </SectionMessage>
        )}

        <Section title="Seed demo data">
          <Text color="color.text.subtle">
            Creates a weld-cell work instruction in the space, plus a CAPA and an NCR in the Jira project, so the whole flow runs in two minutes.
          </Text>
          <Field id="space" label="Confluence space">
            <Select
              inputId="space"
              placeholder="Choose a space"
              options={data.spaces.map((sp) => ({ label: `${sp.name} (${sp.key})`, value: sp.id }))}
              onChange={(o) => setSpaceId(o?.value)}
            />
          </Field>
          <Field id="project" label="Jira project">
            <Select
              inputId="project"
              placeholder="Choose a project"
              options={data.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))}
              onChange={(o) => setProjectKey(o?.value)}
            />
          </Field>
          <Inline>
            <LoadingButton appearance="primary" isDisabled={!spaceId || !projectKey || !!busy} isLoading={busy === 'seed'} onClick={seed}>
              Seed demo data
            </LoadingButton>
          </Inline>
          {!!error && <ErrorSection error={error} />}
        </Section>

        <Section title="Judge checklist">
          <List type="unordered">
            <ListItem>Seed demo data, then follow the steps it lists.</ListItem>
            <ListItem>
              <Text>
                Connect the Interlock Controls Teamwork Graph connector:{' '}
                <Link href="https://admin.atlassian.com" openNewTab>
                  admin.atlassian.com
                </Link>{' '}
                &gt; Apps &gt; Connected apps &gt; Interlock. Rovo Search finds locks and drift events about 5 minutes later.
              </Text>
            </ListItem>
            <ListItem>Open Rovo chat on the demo page, pick the agent Interlock and ask: Has anything on this page drifted from its CAPA?</ListItem>
          </List>
        </Section>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(<App />);
