// "Interlock setup" global page backend: pickers for the seed form, and the one-click demo seed judges use to reproduce the video.
import { adf, createIssue, createPage, linkIssues, listProjects, listSpaces } from './lib/atlassian';
import { getSeed, setSeed } from './lib/store';
import { DEMO_BODY, DEMO_TITLE } from './demo-page';
import type { SeedInput, SeedResult, SetupInfo } from './types';

export async function setupInfo(): Promise<SetupInfo> {
  const [spaces, projects, seeded] = await Promise.all([listSpaces('user'), listProjects(), getSeed()]);
  return { spaces, projects, seeded };
}

export async function seedDemo({ spaceId, projectKey }: SeedInput): Promise<SeedResult> {
  if (!/^[A-Z][A-Z0-9_]+$/.test(projectKey)) throw new Error('Pick a Jira project to hold the demo CAPA and NCR.');
  if (!/^\d+$/.test(spaceId)) throw new Error('Pick a Confluence space for the demo work instruction.');

  const capaKey = await createIssue(
    projectKey,
    'CAPA: Weld cracks on BRK-220 - hold weld current at 185 A ± 5',
    adf.doc(
      adf.p('Problem. Final inspection found cracked fillet welds on BRK-220 brackets from Line 2, cell R2.'),
      adf.p('Root cause. Weld current had drifted low (about 170 A) after an unreviewed edit to work instruction WI-WELD-07, which gave lack of fusion at the weld root.'),
      adf.p('Corrective action. Restore weld current to 185 A ± 5 and wire feed speed to 7.5 m/min ± 0.3 in WI-WELD-07, and lock both values to this CAPA with Interlock so any later edit outside tolerance is caught.'),
      adf.table(['Control', 'Locked value', 'Where'], [
        ['Weld current', '185 A ± 5', 'WI-WELD-07, Process parameters'],
        ['Wire feed speed', '7.5 m/min ± 0.3', 'WI-WELD-07, Process parameters'],
      ]),
      adf.p('Effectiveness check. Zero weld cracks on BRK-220 for 30 days of production, and no open Interlock drift on WI-WELD-07 at the 30-day review.'),
    ),
  );
  const ncrKey = await createIssue(
    projectKey,
    'NCR: Cracked fillet weld on bracket BRK-220, Line 2',
    adf.doc(
      adf.p('Final inspection rejected 3 of 40 BRK-220 brackets: cracks along the toe of the fillet weld on seam 3. Lot quarantined.'),
      adf.p('Disposition. Scrap the 3 brackets, 100% visual inspection of the quarantined lot, root cause and corrective action under ', capaKey, '.'),
    ),
  );
  await linkIssues(ncrKey, capaKey);

  const page = await createPage(spaceId, DEMO_TITLE, DEMO_BODY, 'user').catch((e: Error) => {
    if (!/already exists/i.test(e.message)) throw e;
    return createPage(spaceId, `${DEMO_TITLE} (${new Date().toISOString().slice(0, 16)})`, DEMO_BODY, 'user');
  });

  const result = { pageId: page.id, pageUrl: page.url, capaKey, ncrKey };
  await setSeed(result);
  return result;
}
