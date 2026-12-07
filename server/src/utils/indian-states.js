const stateAliases = new Map([
  ['orissa', 'odisha'],
  ['uttaranchal', 'uttarakhand'],
  ['pondicherry', 'puducherry'],
  ['nct of delhi', 'delhi'],
  ['delhi nct', 'delhi'],
  ['new delhi', 'delhi'],
  ['andaman and nico in', 'andaman and nicobar islands'],
  ['dadra and nagar hav', 'dadra and nagar haveli and daman and diu'],
  ['chattisgarh', 'chhattisgarh'],
  ['megalaya', 'meghalaya'],
  ['andaman and nicobar', 'andaman and nicobar islands'],
  ['dadra and nagar haveli', 'dadra and nagar haveli and daman and diu'],
  ['daman and diu', 'dadra and nagar haveli and daman and diu'],
]);

export function stateKey(value = '') {
  const key = (typeof value === 'string' ? value : '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z]+/g, ' ')
    .trim();
  return stateAliases.get(key) ?? key;
}
