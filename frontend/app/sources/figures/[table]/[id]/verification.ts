import api from '@/lib/api/axios';
import { QUALIFICATION_TABLES, type QualificationTable } from '@/lib/evidence/qualification';
import type { VerificationResponse } from './figureReceipt';

export function figureTable(table: string, id: string): QualificationTable | undefined {
  if (!/^[1-9]\d*$/.test(id)) return undefined;
  return QUALIFICATION_TABLES.find(name => name === table);
}

export async function getFigureVerification(table: QualificationTable, id: string, signal?: AbortSignal) {
  const response = await api.get<VerificationResponse>(`/provenance/verify/${table}`, {
    params: { record_id: id }, signal,
  });
  return response.data;
}
