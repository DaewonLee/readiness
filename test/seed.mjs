// Made-up rows shaped like the real tabs (same headers, blank spacer rows, a placeholder row
// with only an id, and a knives value in a column without a header). Used by the tests and
// the local dev server; none of this is real lab data.
import { FakeSpreadsheet } from './fake-gas.mjs';

export const SAMPLES = [
  ['Sample ID', 'start', 'finish', 'preparer', 'geometry', 'sectioning', 'osmium', 'resin', 'perfusion', 'aldehyde fixation', 'transport and storage', 'buffer', 'dehydration', 'strain', 'sex', 'notes', 'Current location'],
  ['T1', '9/2/2026', '9/14/2026', 'Alex', 'sagittal, 1-2mm', 'razor blade', '1x', 'Epon hard', 'immersion', '2% GA', 'N/A', 'cacodylate', '', 'C57 Bl6', 'unknown', 'Cracked during trimming', 'gone'],
  ['T2', '9/2/2026', '9/14/2026', 'Alex', 'sagittal, 1-2mm', 'razor blade', 'Reduced', 'Epon hard', 'immersion', '2% GA', 'N/A', 'cacodylate', '', 'C57 Bl6', 'unknown', 're-embedded', 'Lab B'],
  ['T3', '9/20/2026', '10/1/2026', 'Alex', 'whole brain', 'N/A', '1x', 'Spurrs', 'immersion', '2% GA', 'N/A', 'cacodylate', '', 'C57 Bl6', 'unknown', '', 'HQ'],
  [],
  ['U1', '10/5/2026', '10/19/2026', 'Jordan', 'coronal, 300 µm', 'vibratome', '1x', 'LX-112', 'perfused', '', 'fixative/PBS', '', '', '', 'M', '', 'HQ'],
  ['U2', '10/5/2026', '10/19/2026', 'Jordan', 'coronal, 300 µm', 'vibratome', '1x', 'LX-112', 'perfused', '', 'fixative/PBS', '', '', '', 'F', 'Small bubbles near the surface', 'Lab B'],
];

export const SERIES = [
  ['Series ID', 'start', 'finish', 'preparer', 'knife ID', 'sample ID', 'substrate', 'thickness', 'cutting speed', 'cycle time', '# of sections', 'viewer links'],
  ['1', '', '', 'Alex', '', '', 'CNT'],
  [],
  ['1', '10/22/2026', '10/22/2026', 'J', 'Syntek 10mm', 'T2', 'aluminum', '100nm', '0.4', '', '~500',
    'aligned stack https://viewer.example.org/datasets/lab/T2-series-1\nhttps://viewer.example.org/annotations/5f2c9e1b?view=xy'],
  ['2', '10/23/2026', '10/23/2026', 'J', 'XY 100', 'U1', 'polyester', '150nm', '0.6', '', '~12'],
  ['3', '', '', 'J'],
  ['4'],
];

export const KNIVES = [
  ['Maker', 'SN', 'Width', 'angle', 'Ultra / Histo', 'Usage', 'Location', 'knife marks', 'cutting quality'],
  ['Syntek', '', '4', '45', 'Ultra', 'New', 'HQ'],
  ['Syntek', 'SY-0001', '10', '45', 'Ultra', '~2000', 'HQ', 'yes', 'good'],
  ['Diatome', 'XY 100', '6', '45', 'histo', 'Cut in half', 'HQ', 'no', 'thin/thick'],
  ['Diatome', 'XY 200', '8', '45', 'histo', 'used', 'HQ', '?', '?', 'second-hand'],
];

export function seedSpreadsheet() {
  const ss = new FakeSpreadsheet();
  ss.addSheet('samples', SAMPLES, 34);
  ss.addSheet('series', SERIES, 29);
  ss.addSheet('knives', KNIVES, 26);
  ss.addSheet('Syntek/Diatome', [[], ['SYM4045 (4.0mm / 45° / Ultra / Wet)', '', '4000']], 26);
  return ss;
}
