/** Converts native form controls into an API payload. Empty strings let the API clear nullable fields. */
export function formToPayload(form: HTMLFormElement): Record<string, unknown> {
  const data = new FormData(form);
  const payload: Record<string, unknown> = {};
  for (const [key, value] of data.entries()) {
    if (typeof value === "string") payload[key] = value;
  }
  return payload;
}

export function checkboxValue(form: HTMLFormElement, name: string): boolean {
  const element = form.elements.namedItem(name);
  if (element instanceof HTMLInputElement) return element.checked;
  return false;
}

/** Adds explicit boolean fields (checkbox state) to a payload. */
export function payloadWithBooleans(form: HTMLFormElement, names: string[]): Record<string, unknown> {
  const payload = formToPayload(form);
  for (const name of names) payload[name] = checkboxValue(form, name);
  return payload;
}
