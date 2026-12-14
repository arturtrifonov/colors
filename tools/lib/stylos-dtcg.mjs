// How Stylos reads a Figma DTCG export (its tools/lib/convert.mjs), copied so
// that the test of Colors' DTCG export checks it against the reader it feeds.
// Keep in step with Stylos when its import changes.
export const isColor = (value) =>
  value !== null && typeof value === "object" && "components" in value;

/**
 * What a variable is bound to, and the opacity applied on top of it.
 *
 * Figma states a binding in one of two shapes. `com.figma.aliasData` is a
 * plain one: this variable *is* that variable. `com.figma.composedColor` is a
 * binding carrying its own opacity — a capability Figma gained in September
 * 2026, and the reason the shadow colours stopped being literals. Both are
 * references, and a composed colour is not a special kind of value: it is a
 * reference plus one number.
 *
 * The opacity returned is **the factor applied at this hop**, not the
 * composed result. `$value.alpha` is the result — the target's own alpha
 * multiplied by this opacity — and storing that would double-count the day a
 * role is bound to a palette step that is itself translucent, because
 * `resolve()` already multiplies an alpha in on every hop it passes.
 *
 * @returns {{alias: {collection: string, name: string}|null, opacity: object|null}}
 */
export function bindingOf(extensions) {
  const plain = extensions["com.figma.aliasData"];
  if (plain) {
    return {
      alias: { collection: plain.targetVariableSetName, name: plain.targetVariableName },
      opacity: null,
    };
  }

  const composed = extensions["com.figma.composedColor"];
  const arg = composed?.colorArg;
  if (arg?.type === "alias") {
    return {
      alias: { collection: arg.alias.targetVariableSetName, name: arg.alias.targetVariableName },
      // Taken raw. An opacity that is not a plain number cannot be stored as
      // an alpha, and checkRawValues is where that is said.
      opacity: composed.opacityArg ?? null,
    };
  }

  // A composed colour whose colour is a literal is a literal with an alpha,
  // and the literal path already handles it from $value.
  return { alias: null, opacity: null };
}

/** The opacity of a composed binding as a percentage, or null if it has none. */
export function opacityPercent(record) {
  return record?.opacity?.type === "number" ? record.opacity.value : null;
}

/**
 * Walk a DTCG document into an ordered Map of token path -> record. A node is
 * a leaf once it carries $type and $value; $extensions is metadata at every
 * level and is never a token.
 */
export function flattenDocument(document) {
  const tokens = new Map();

  const walk = (node, prefix) => {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$extensions") continue;
      if (value === null || typeof value !== "object") continue;

      const segments = [...prefix, key];
      if ("$type" in value && "$value" in value) {
        const extensions = value.$extensions ?? {};
        const binding = bindingOf(extensions);
        tokens.set(segments.join("/"), {
          type: value.$type,
          value: value.$value,
          id: extensions["com.figma.variableId"] ?? null,
          scopes: extensions["com.figma.scopes"] ?? null,
          // Figma records what a variable is bound to. This is the alias
          // graph itself, straight from the file — not something to infer.
          alias: binding.alias,
          // The opacity applied on top of that binding, where there is one,
          // exactly as Figma states it — see bindingOf.
          opacity: binding.opacity,
        });
      } else {
        walk(value, segments);
      }
    }
  };

  // Object.entries on a group whose children are all pure digits (palette hue
  // groups — the only such case in the data) enumerates them in ascending
  // numeric order rather than source order. Figma already writes them
  // ascending, so this is invisible, and it can only reorder siblings inside
  // one group — never change a value.
  walk(document, []);
  return tokens;
}

export function documentMode(document) {
  return document.$extensions?.["com.figma.modeName"] ?? null;
}

export function toHex(components) {
  return (
    "#" +
    components
      .map((c) => Math.min(255, Math.max(0, Math.round(c * 255))).toString(16).padStart(2, "0"))
      .join("")
  );
}

