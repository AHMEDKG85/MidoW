/** Strip optional UTF-8 BOM and parse backup JSON safely. */
export function parseBackupJsonText(rawText: string): unknown {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('Empty backup file');
  }
  return JSON.parse(cleaned);
}

/** Read an uploaded file as UTF-8 / UTF-16 text with FileReader fallback for older WebViews. */
export async function readUploadedTextFile(file: File): Promise<string> {
  if (typeof file.arrayBuffer === 'function' && typeof TextDecoder !== 'undefined') {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    return new TextDecoder('utf-8').decode(bytes);
  }
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

/** Extract customer records from both legacy array exports and wrapped backups. */
export function extractCustomerBackupRecords(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return null;

  const record = value as Record<string, unknown>;
  // Current and known legacy backup wrappers. Do not treat unrelated arrays
  // (inventory models, repairs, etc.) as customer records.
  for (const key of ['customers', 'customerRecords', 'clients']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  for (const key of ['data', 'state', 'payload', 'backup']) {
    const nested = record[key];
    if (nested && typeof nested === 'object') {
      const extracted = extractCustomerBackupRecords(nested);
      if (extracted) return extracted;
    }
  }
  return null;
}

/** Extract repair records from raw array exports or wrapped backup objects. */
export function extractRepairBackupRecords(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return null;

  const record = value as Record<string, unknown>;
  for (const key of ['repairs', 'repairRecords']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  for (const key of ['data', 'state', 'payload', 'backup']) {
    const nested = record[key];
    if (nested && typeof nested === 'object') {
      const extracted = extractRepairBackupRecords(nested);
      if (extracted) return extracted;
    }
  }
  return null;
}


/** Map common legacy customer export field names to the current CRM schema. */
export function prepareCustomerBackupRecords(records: unknown[]): unknown[] {
  return records.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const row = value as Record<string, unknown>;
    return {
      ...row,
      id: row.id ?? row.customerId ?? row.customer_id,
      name: row.name ?? row.customerName ?? row.fullName ?? row.clientName ?? row.n,
      phone: row.phone ?? row.mobile ?? row.phoneNumber ?? row.ph,
      frame: row.frame ?? row.frameName ?? row.glassesFrame,
      lens: row.lens ?? row.lensName ?? row.lensType,
      date: row.date ?? row.createdAt ?? row.created_at,
      status: row.status ?? row.stage ?? row.s,
      hist: row.hist ?? row.history ?? row.h,
      tok: row.tok ?? row.token ?? row.trackingToken,
      pickupDate: row.pickupDate ?? row.pickup ?? row.deliveryDate,
      delivered: row.delivered ?? row.isDelivered,
    };
  });
}
