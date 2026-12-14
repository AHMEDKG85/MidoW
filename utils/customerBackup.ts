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
