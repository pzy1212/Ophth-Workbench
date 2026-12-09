export type ClassNameValue = string | false | null | undefined;

export function cx(...values: ClassNameValue[]): string {
  return values.filter(Boolean).join(" ");
}
