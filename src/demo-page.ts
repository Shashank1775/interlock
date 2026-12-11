// Demo work instruction (Confluence storage XHTML), written the way the editor stores it. Plant and part are fictional.
export const DEMO_TITLE = 'WI-WELD-07 Bracket weld, Line 2';

const row = (parameter: string, setting: string, check: string) =>
  `<tr><td><p>${parameter}</p></td><td><p>${setting}</p></td><td><p>${check}</p></td></tr>`;

export const DEMO_BODY = [
  '<p><strong>Document:</strong> WI-WELD-07</p>',
  '<p><strong>Revision:</strong> C</p>',
  '<p><strong>Part:</strong> BRK-220 bracket</p>',
  '<p><strong>Cell:</strong> R2 robotic MIG cell, Line 2, Plant 4</p>',
  '<ac:structured-macro ac:name="note" ac:schema-version="1"><ac:rich-text-body>',
  '<p>Settings in the process parameters table are controlled by a CAPA. Stop the cell and call the cell lead if a setting is out of range. Do not edit them without an approved change request.</p>',
  '</ac:rich-text-body></ac:structured-macro>',
  '<h2>Process parameters</h2>',
  '<table data-layout="default"><colgroup><col style="width: 240.0px;" /><col style="width: 180.0px;" /><col style="width: 300.0px;" /></colgroup><tbody>',
  '<tr><th><p><strong>Parameter</strong></p></th><th><p><strong>Setting</strong></p></th><th><p><strong>Check</strong></p></th></tr>',
  row('Weld current', '185 A &plusmn; 5', 'Power source display, first part of every shift'),
  row('Wire feed speed', '7.5 m/min &plusmn; 0.3', 'Wire feeder display'),
  row('Arc voltage', '24&ndash;26 V', 'Power source display'),
  row('Travel speed', '45 cm/min +5/-3', 'Robot program WLD07, seam 3'),
  row('Shielding gas flow', '&ge; 15 L/min', 'Flowmeter at the torch, start of shift'),
  row('Interpass temperature', '&le; 150 &deg;C', 'Contact thermometer before the second pass'),
  row('Contact tip to work distance', '15&nbsp;mm &plusmn; 2', 'CTWD gauge G-15'),
  row('Filler wire', 'ER70S-6, 1.0 mm', 'Spool label against the job card'),
  '</tbody></table>',
  '<h2>Sequence</h2>',
  '<ol><li><p>Load the bracket in fixture F-220 and close both clamps.</p></li>',
  '<li><p>Run program WLD07 and keep the cell door closed until the arc stops.</p></li>',
  '<li><p>Unload, cool in air and stamp the part with the shift code.</p></li></ol>',
  '<h2>Inspection</h2>',
  '<ul><li><p>Torque check: 25 N&middot;m &plusmn; 2</p></li>',
  '<li><p>Sampling: 5 parts per shift</p></li></ul>',
].join('');
