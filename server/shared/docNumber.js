export async function recordAudit(client, { companyId, userId, action, entityType, entityId, metadata = {} }) {
  await client.query(
    `INSERT INTO audit_logs (company_id, user_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [companyId ?? null, userId ?? null, action, entityType ?? null, entityId != null ? String(entityId) : null, JSON.stringify(metadata)],
  );
}

export async function nextDocumentNumber(client, { companyId, docType, prefix, date = new Date() }) {
  const clientDate = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(clientDate.getTime())) throw new Error('Invalid document date');

  const companyResult = await client.query(
    'SELECT financial_year_start_month FROM companies WHERE id = $1',
    [companyId],
  );
  const startMonth = companyResult.rows[0]?.financial_year_start_month ?? 4;
  const year = clientDate.getFullYear();
  const month = clientDate.getMonth() + 1;
  const startYear = month >= startMonth ? year : year - 1;
  const endYear = startYear + 1;
  const fy = `${startYear}-${String(endYear).slice(-2)}`;

  const seq = await client.query(
    `INSERT INTO document_sequences (company_id, doc_type, financial_year, prefix, next_number)
     VALUES ($1, $2, $3, $4, 2)
     ON CONFLICT (company_id, doc_type, financial_year)
     DO UPDATE SET next_number = document_sequences.next_number + 1, updated_at = now()
     RETURNING next_number - 1 AS used_number`,
    [companyId, docType, fy, prefix ?? ''],
  );
  const number = seq.rows[0].used_number;
  return `${prefix ?? ''}${fy}-${String(number).padStart(4, '0')}`;
}
