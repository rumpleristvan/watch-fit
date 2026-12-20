// Streams an Apple Health export from disk: either the ZIP as exported from the iPhone,
// or export.xml itself (macOS unpacks the ZIP on double-click). Nothing is held in memory
// except what ExportParser keeps.

import { Unzip, UnzipInflate } from 'fflate';
import { ExportParser, type ScanOptions, type ScanResult } from './export';

export type Progress = (readBytes: number, totalBytes: number) => void;

export async function readExport(file: Blob, opts: ScanOptions, onProgress?: Progress): Promise<ScanResult> {
  const parser = new ExportParser(opts);
  const decoder = new TextDecoder('utf-8');
  const zip = await isZip(file);

  let found = false, error: Error | null = null;
  const unzip = new Unzip(entry => {
    if (found || !isExportXml(entry.name)) return;
    found = true;
    entry.ondata = (err, data, final) => {
      if (err) { error = err; return; }
      parser.push(decoder.decode(data, { stream: !final }));
    };
    entry.start();
  });
  unzip.register(UnzipInflate);

  let read = 0;
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value.length;
    if (zip) unzip.push(value, false);
    else parser.push(decoder.decode(value, { stream: true }));
    if (error) throw error;
    onProgress?.(read, file.size);
  }
  if (zip) unzip.push(new Uint8Array(0), true);
  else parser.push(decoder.decode());
  if (error) throw error;
  if (zip && !found) throw new Error('A ZIP-ben nincs export.xml. Biztosan az Egészség app exportja?');
  return parser.result();
}

async function isZip(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b;  // "PK"
}

/** apple_health_export/export.xml; the name is localised in some languages, and
 *  export_cda.xml (clinical documents) sits next to it. */
export function isExportXml(path: string): boolean {
  const parts = path.split('/');
  const name = parts[parts.length - 1].toLowerCase();
  return parts.length <= 2 && name.endsWith('.xml') && !name.includes('cda');
}
