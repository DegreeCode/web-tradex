// Form renders create a fresh record, even when every editable field is unchanged.
// Include the field names and nested settings so reordered or in-place edits are visible.
const recordStart = Symbol();
const recordEnd = Symbol();

function collectFields(value: unknown, fields: unknown[], depth: number): boolean {
  if (typeof value === "function") return false;
  if (value === null || typeof value !== "object") {
    fields.push(value);
    return true;
  }
  // Other inputs keep their original JSON semantics (arrays, dates, custom toJSON, etc.).
  if (depth > 1 || Object.getPrototypeOf(value) !== Object.prototype || "toJSON" in value) return false;
  fields.push(recordStart);
  for (const key of Object.keys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field || !("value" in field)) return false;
    fields.push(key);
    if (!collectFields(field.value, fields, depth + 1)) return false;
  }
  fields.push(recordEnd);
  return true;
}

export function createOrderInputKey() {
  let previous: unknown[] | undefined;
  let key: string;
  return (inputs: unknown): string => {
    const fields: unknown[] = [];
    if (!collectFields(inputs, fields, 0)) return JSON.stringify(inputs);
    const prior = previous;
    if (prior && fields.length === prior.length && fields.every((field, i) => Object.is(prior[i], field))) return key;
    key = JSON.stringify(inputs);
    previous = fields;
    return key;
  };
}
