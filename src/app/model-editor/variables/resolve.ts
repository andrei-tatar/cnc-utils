import type { FormlyFieldConfig } from '@ngx-formly/core';
import { evaluateNumber, evaluateVariables, Variables } from './evaluate';

/**
 * Where the number fields are in a model, read from its form: the keys of
 * number fields, of nested settings and of lists, at each level.
 */
type NumberSchema = {
  numbers: Set<string>;
  objects: Map<string, NumberSchema>;
  lists: Map<string, NumberSchema>;
};

const schemas = new WeakMap<object, NumberSchema>();

/** The number fields in `fields` (read once per field config). */
export function numberSchema(fields: FormlyFieldConfig[]): NumberSchema {
  let schema = schemas.get(fields);
  if (!schema) {
    schema = { numbers: new Set(), objects: new Map(), lists: new Map() };
    for (const field of fields) {
      addField(schema, field);
    }
    schemas.set(fields, schema);
  }
  return schema;
}

function addField(schema: NumberSchema, field: FormlyFieldConfig) {
  const key = field.key;
  if (key === undefined || key === null) {
    // A group (a shape type's settings, a box): its fields are on this level.
    field.fieldGroup?.forEach((child) => addField(schema, child));
    return;
  }
  const name = String(key);
  if (field.type === 'number') {
    schema.numbers.add(name);
  } else if (field.fieldArray && typeof field.fieldArray === 'object') {
    merge(schema.lists, name, field.fieldArray.fieldGroup ?? []);
  } else if (field.fieldGroup) {
    merge(schema.objects, name, field.fieldGroup);
  }
}

/** The same key can be used by more than one variant: take all of them. */
function merge(
  into: Map<string, NumberSchema>,
  key: string,
  fields: FormlyFieldConfig[],
) {
  const existing = into.get(key);
  if (!existing) {
    into.set(key, numberSchema(fields));
    return;
  }
  const extra = numberSchema(fields);
  into.set(key, {
    numbers: new Set([...existing.numbers, ...extra.numbers]),
    objects: new Map([...existing.objects, ...extra.objects]),
    lists: new Map([...existing.lists, ...extra.lists]),
  });
}

/**
 * `value` with every number field's expression replaced by its value (or
 * `null`, like an empty field, when it can't be worked out). Everything
 * else, strings included, is shared with `value`.
 *
 * `forDisplay` (labels): values are rounded, and an expression that can't
 * be worked out is kept as typed.
 */
export function resolveNumbers<T>(
  value: T,
  schema: NumberSchema,
  variables: Variables,
  forDisplay = false,
): T {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }
  const resolved = { ...value } as Record<string, unknown>;
  for (const key of schema.numbers) {
    const input = resolved[key];
    if (typeof input === 'string') {
      const result = evaluateNumber(input, variables);
      resolved[key] =
        result && 'value' in result
          ? forDisplay
            ? Math.round(result.value * 1e4) / 1e4
            : result.value
          : forDisplay
            ? input
            : null;
    }
  }
  for (const [key, nested] of schema.objects) {
    resolved[key] = resolveNumbers(
      resolved[key],
      nested,
      variables,
      forDisplay,
    );
  }
  for (const [key, item] of schema.lists) {
    const list = resolved[key];
    if (Array.isArray(list)) {
      resolved[key] = list.map((entry) =>
        resolveNumbers(entry, item, variables, forDisplay),
      );
    }
  }
  return resolved as T;
}

/**
 * The model as the pipelines use it: the variables worked out (in order)
 * and put in place of the expressions in every number field.
 */
export function resolveModel<
  T extends { variables?: Array<{ id: string; value: unknown }> },
>(model: T, fields: FormlyFieldConfig[]): T {
  const variables = evaluateVariables(model.variables as any);
  const resolved = resolveNumbers(model, numberSchema(fields), variables);
  return {
    ...resolved,
    variables: (model.variables ?? []).map((variable) => {
      const result = variables.byId.get(variable.id);
      return {
        ...variable,
        value: result && 'value' in result ? result.value : null,
      };
    }),
  };
}

/** A number field whose expression can't be worked out. */
export type Unresolved = {
  /** The list it's in at the top of the model (`tools`, …), or the
   * settings (`stock`, `gcode`). */
  section: string;
  /** The item of that list it's in (or under), if it's in a list. */
  item?: Record<string, unknown>;
  /** The expression, as typed. */
  expression: string;
  /** What's wrong with it. */
  error: string;
};

/**
 * Every number field in `model` whose expression can't be worked out (the
 * pipelines get `null` for it, like an empty field), with the top-level
 * item it belongs to. The variables themselves are left out: their own
 * problems show where they're edited.
 */
export function unresolvedNumbers(
  model: Record<string, unknown> & {
    variables?: Array<{ id: string; value: unknown }>;
  },
  fields: FormlyFieldConfig[],
): Unresolved[] {
  const variables = evaluateVariables(model.variables as any);
  const schema = numberSchema(fields);
  const found: Unresolved[] = [];
  const walk = (
    value: unknown,
    at: NumberSchema,
    section: string,
    item: Record<string, unknown> | undefined,
  ) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return;
    }
    const record = value as Record<string, unknown>;
    for (const key of at.numbers) {
      const input = record[key];
      if (typeof input !== 'string') continue;
      const result = evaluateNumber(input, variables);
      if (result && 'error' in result) {
        found.push({
          section,
          ...(item ? { item } : {}),
          expression: input,
          error: String(result.error),
        });
      }
    }
    for (const [key, nested] of at.objects) {
      walk(record[key], nested, section, item);
    }
    for (const [key, entry] of at.lists) {
      const list = record[key];
      if (!Array.isArray(list)) continue;
      for (const element of list) {
        walk(element, entry, section, item ?? element);
      }
    }
  };
  for (const [key, nested] of schema.objects) {
    walk(model[key], nested, key, undefined);
  }
  for (const [key, entry] of schema.lists) {
    if (key === 'variables') continue;
    const list = model[key];
    if (!Array.isArray(list)) continue;
    for (const element of list) walk(element, entry, key, element);
  }
  return found;
}
