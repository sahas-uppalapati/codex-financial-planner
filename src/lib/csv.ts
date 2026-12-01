// Protect user-provided names from spreadsheet formula interpretation, including leading whitespace.
export function csvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === "string" && /^[\s]*[=+@-]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}
export function downloadCsv(
  contents: string,
  filename = "careerworth-projection.csv",
) {
  downloadText(contents, filename, "text/csv;charset=utf-8;");
}

export function downloadText(contents: string, filename: string, contentType: string) {
  const url = URL.createObjectURL(
    new Blob([contents], { type: contentType }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
