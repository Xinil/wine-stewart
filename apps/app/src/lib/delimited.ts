export interface ParsedTable {
  headers: string[];
  rows: Record<string, string>[];
  delimiter: "," | "\t";
}

/**
 * Minimal RFC-4180 style parser: quoted cells, escaped quotes ("") and CRLF all survive.
 * The delimiter is sniffed from the header line so a Numbers/Excel tab export works unchanged.
 */
export function parseDelimited(input: string): ParsedTable {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstLine = text.split("\n").find((line) => line.trim().length > 0) ?? "";
  const delimiter = sniffDelimiter(firstLine);

  const records: string[][] = [];
  let cell = "";
  let row: string[] = [];
  let quoted = false;
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 2;
          continue;
        }
        quoted = false;
        index += 1;
        continue;
      }
      cell += char;
      index += 1;
      continue;
    }

    if (char === '"') {
      quoted = true;
      index += 1;
      continue;
    }

    if (char === delimiter) {
      row.push(cell);
      cell = "";
      index += 1;
      continue;
    }

    if (char === "\n") {
      row.push(cell);
      records.push(row);
      row = [];
      cell = "";
      index += 1;
      continue;
    }

    cell += char;
    index += 1;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    records.push(row);
  }

  const cleaned = records.filter((record) => record.some((value) => value.trim().length > 0));
  const headerRecord = cleaned.shift() ?? [];
  const headers = headerRecord.map((header, position) =>
    header.trim() ? header.trim() : `Column ${position + 1}`
  );

  const rows = cleaned.map((record) => {
    const mapped: Record<string, string> = {};
    headers.forEach((header, position) => {
      mapped[header] = (record[position] ?? "").trim();
    });
    return mapped;
  });

  return { headers, rows, delimiter };
}

function sniffDelimiter(headerLine: string): "," | "\t" {
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  const commas = (headerLine.match(/,/g) ?? []).length;
  return tabs > commas ? "\t" : ",";
}

export function delimiterLabel(delimiter: "," | "\t"): string {
  return delimiter === "\t" ? "tab-separated" : "comma-separated";
}
