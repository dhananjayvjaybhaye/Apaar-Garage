import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'csv-parse/sync';
import { stateKey } from '../src/utils/indian-states.js';

const title = (value) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|[\s(/-])\p{L}/gu, (letter) => letter.toUpperCase())
    .replace(/\bAnd\b/g, 'and');
const clean = (value = '') => (/^(?:NA|N\/A|NULL|-)?$/i.test(value.trim()) ? '' : value.trim());
const sort = (left, right) => left.localeCompare(right, 'en');

export function convertDirectory(csv) {
  const rows = parse(csv, {
    bom: true,
    columns: (headers) => headers.map((header) => header.toLowerCase().replace(/[^a-z]/g, '')),
    skip_empty_lines: true,
    trim: true,
  });
  if (
    !rows.length ||
    !['pincode', 'statename', 'officename'].every((field) => field in rows[0]) ||
    !['district', 'districtname'].some((field) => field in rows[0])
  ) {
    throw new Error(
      'Expected India Post CSV columns for pincode, state, district, and office name.',
    );
  }
  const records = new Map();
  const regions = [];
  const regionIds = new Map();
  const states = new Set();
  let skipped = 0;
  for (const row of rows) {
    const pin = row.pincode;
    const district = title(clean(row.district || row.districtname));
    const locality = title(
      clean(row.officename).replace(/\s+(?:[BSH]\.?\s?O\.?|G\.?\s?P\.?\s?O\.?)$/i, ''),
    );
    if (!/^[1-9]\d{5}$/.test(pin) || !clean(row.statename) || !district || !locality) {
      skipped++;
      continue;
    }
    const state =
      pin.startsWith('194') && ['Kargil', 'Leh'].includes(district)
        ? 'Ladakh'
        : title(stateKey(row.statename));
    const city = title(
      clean(row.city || row.cityname) ||
        clean(row.taluk || row.taluka) ||
        (state === 'Delhi' ? state : district),
    );
    const region = [state, district, city];
    const key = JSON.stringify(region);
    if (!regionIds.has(key)) {
      regionIds.set(key, regions.length);
      regions.push(region);
    }
    const id = regionIds.get(key);
    if (!records.has(pin)) records.set(pin, new Map());
    const localities = records.get(pin);
    if (!localities.has(id)) localities.set(id, new Set());
    localities.get(id).add(locality);
    states.add(state);
  }
  return {
    regions,
    pins: Object.fromEntries(
      [...records].map(([pin, entries]) => [
        pin,
        [...entries].map(([id, places]) => [id, [...places].sort(sort)]),
      ]),
    ),
    stats: { rows: rows.length, skipped, states: states.size, pins: records.size },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const source = process.argv[2];
  if (!source) throw new Error('Pass the path to the India Post CSV after --.');
  const input = await readFile(source);
  const { stats, ...directory } = convertDirectory(input.toString('utf8'));
  if (stats.pins < 18_000 || stats.states !== 36)
    throw new Error('Expected a full India Post directory: ' + JSON.stringify(stats));
  const output = new URL('../data/pincodes.json', import.meta.url);
  await mkdir(new URL('.', output), { recursive: true });
  const file = JSON.stringify(directory);
  await writeFile(output, file + '\n');
  process.stdout.write(
    JSON.stringify({
      ...stats,
      bytes: Buffer.byteLength(file),
      sha256: createHash('sha256').update(input).digest('hex'),
      file: fileURLToPath(output),
    }) + '\n',
  );
}
