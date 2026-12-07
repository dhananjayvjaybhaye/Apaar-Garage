import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const directory = new URL('../../data/pincodes.json', import.meta.url);
export const pincodeDirectoryPath = fileURLToPath(directory);
let readDirectory;

export async function lookupPincode(pincode) {
  readDirectory ??= readFile(directory, 'utf8').then(JSON.parse);
  const { pins, regions } = await readDirectory;
  return (pins[pincode] ?? []).map(([id, localities]) => {
    const [state, district, city] = regions[id];
    return { state, district, city, localities };
  });
}
