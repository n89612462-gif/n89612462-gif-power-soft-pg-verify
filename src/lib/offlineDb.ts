import Dexie, { type Table } from 'dexie';
import type {
  Account,
  Branch,
  CurrencyRate,
  InvoiceLineInput,
  Party,
  Product,
  Warehouse,
} from '../shared/types.ts';

export interface CachedWorkspaceSnapshot {
  companyId: string;
  products: Product[];
  parties: Party[];
  currencies: CurrencyRate[];
  branches: Branch[];
  warehouses: Warehouse[];
  accounts: Account[];
  updatedAt: string;
}

export interface OfflineOutboxItem {
  idempotencyKey: string;
  companyId: string;
  type: 'SALE';
  payload: {
    branch_id?: string;
    warehouse_id?: string;
    session_id?: string | null;
    terminal_id?: string | null;
    customer_id?: string | null;
    doc_type: 'SALE' | 'RETURN';
    original_invoice_id?: string | null;
    currency_code: string;
    exchange_rate: string;
    payment_method: 'CASH' | 'CARD' | 'CREDIT' | 'BANK';
    paid_tx: string;
    offline_ref: string;
    lines: InvoiceLineInput[];
  };
  summary: string;
  totalTx: string;
  currencyCode: string;
  status: 'PENDING' | 'SYNCED' | 'FAILED';
  error?: string;
  createdAt: string;
}

class PowerSoftOfflineDb extends Dexie {
  cached_catalog!: Table<CachedWorkspaceSnapshot, string>;
  sync_outbox!: Table<OfflineOutboxItem, string>;

  constructor() {
    super('powersoft_offline_v1');
    this.version(1).stores({
      cached_catalog: 'companyId, updatedAt',
      sync_outbox: 'idempotencyKey, companyId, status, createdAt',
    });
  }
}

export const offlineDb = new PowerSoftOfflineDb();

export async function cacheWorkspaceSnapshot(snapshot: CachedWorkspaceSnapshot): Promise<void> {
  await offlineDb.cached_catalog.put(snapshot);
}

export async function getCachedWorkspaceSnapshot(companyId: string): Promise<CachedWorkspaceSnapshot | undefined> {
  return offlineDb.cached_catalog.get(companyId);
}

export async function enqueueOfflineSale(item: OfflineOutboxItem): Promise<void> {
  await offlineDb.sync_outbox.put(item);
}

export async function listOutboxItems(companyId: string): Promise<OfflineOutboxItem[]> {
  return offlineDb.sync_outbox
    .where('companyId')
    .equals(companyId)
    .reverse()
    .sortBy('createdAt');
}

export async function updateOutboxStatus(
  idempotencyKey: string,
  status: 'SYNCED' | 'FAILED',
  error?: string
): Promise<void> {
  await offlineDb.sync_outbox.update(idempotencyKey, { status, error });
}

export async function clearSyncedOutbox(companyId: string): Promise<void> {
  const synced = await offlineDb.sync_outbox
    .where('companyId')
    .equals(companyId)
    .filter((item) => item.status === 'SYNCED')
    .toArray();
  await offlineDb.sync_outbox.bulkDelete(synced.map((i) => i.idempotencyKey));
}
