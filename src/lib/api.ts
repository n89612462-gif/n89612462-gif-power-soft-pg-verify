import type {
  Account,
  AuditLogRecord,
  Branch,
  CashierDirectoryItem,
  CashRegisterSession,
  Company,
  CurrencyRate,
  ExpenseRecord,
  FinancialStatements,
  InvoiceLineInput,
  JournalEntry,
  Party,
  PaymentRecord,
  PriceTaxMode,
  Product,
  PurchaseInvoice,
  SalesInvoice,
  StaffMember,
  StockMovement,
  UserRole,
  Warehouse,
} from '../shared/types.ts';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  company_id: string;
  can_void_invoice?: boolean;
  can_edit_invoice?: boolean;
  shift_id?: string | null;
  terminal_id?: string | null;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
  company: Company;
  session?: CashRegisterSession;
}

export interface WorkspaceBootstrap {
  company: Company;
  branches: Branch[];
  warehouses: Warehouse[];
  currencies: CurrencyRate[];
  products: Product[];
  parties: Party[];
  accounts: Account[];
  sales: SalesInvoice[];
  purchases: PurchaseInvoice[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  journals: JournalEntry[];
  movements: StockMovement[];
  auditLogs: AuditLogRecord[];
  sessions: CashRegisterSession[];
  staff: StaffMember[];
  statements: FinancialStatements;
  storageAdapter: {
    engine: string;
    pgMigrationDir: string;
    immutabilityTriggersActive: boolean;
  };
}

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  listCompanies: () =>
    request<{ companies: Array<Pick<Company, 'id' | 'name_ar' | 'name_en' | 'base_currency' | 'is_demo'>> }>(
      '/api/v1/companies'
    ),

  listCashiers: () => request<{ cashiers: CashierDirectoryItem[] }>('/api/v1/auth/cashiers'),

  demoLogin: () => request<AuthResponse>('/api/v1/auth/demo-login', { method: 'POST' }),

  login: (body: { email: string; password: string; company_id?: string }) =>
    request<AuthResponse>('/api/v1/auth/login', { method: 'POST', body: JSON.stringify(body) }),

  cashierLogin: (body: { cashier_id: string; pin: string }) =>
    request<AuthResponse>('/api/v1/auth/cashier-login', { method: 'POST', body: JSON.stringify(body) }),

  shiftLogin: (body: { shift_access_code: string; company_id?: string }) =>
    request<AuthResponse>('/api/v1/auth/shift-login', { method: 'POST', body: JSON.stringify(body) }),

  managerPinLogin: (body: { company_id?: string; email?: string; pin: string }) =>
    request<AuthResponse>('/api/v1/auth/manager-pin-login', { method: 'POST', body: JSON.stringify(body) }),

  updateManagerPin: (pin: string) =>
    request<{ ok: true }>('/api/v1/auth/manager-pin', { method: 'POST', body: JSON.stringify({ pin }) }),

  register: (body: {
    company_name_ar: string;
    company_name_en: string;
    base_currency: string;
    price_tax_mode: PriceTaxMode;
    default_tax_rate: string;
    full_name: string;
    email: string;
    password: string;
    manager_pin?: string;
    opening_cash?: string;
  }) => request<AuthResponse>('/api/v1/auth/register', { method: 'POST', body: JSON.stringify(body) }),

  bootstrap: () => request<WorkspaceBootstrap>('/api/v1/bootstrap'),

  listSessions: () => request<{ sessions: CashRegisterSession[] }>('/api/v1/pos/sessions'),

  createShift: (body: {
    warehouse_id?: string;
    terminal_id: string;
    terminal_name?: string;
    cashier_id: string;
    opening_cash_base: string;
    shift_access_code: string;
    allow_credit_sales?: boolean;
    allow_invoice_edit_void?: boolean;
    max_discount_pct?: string;
    notes?: string;
  }) => request<{ session: CashRegisterSession }>('/api/v1/pos/sessions', { method: 'POST', body: JSON.stringify(body) }),

  openSession: (body: {
    branch_id?: string;
    warehouse_id?: string;
    terminal_id?: string;
    terminal_name?: string;
    opening_cash_base: string;
    allow_credit_sales?: boolean;
    allow_invoice_edit_void?: boolean;
    max_discount_pct?: string;
    notes?: string;
  }) => request<{ session: CashRegisterSession }>('/api/v1/pos/sessions/open', { method: 'POST', body: JSON.stringify(body) }),

  closeSession: (sessionId: string, body: { closing_cash_counted_base: string; notes?: string }) =>
    request<{ session: CashRegisterSession }>(`/api/v1/pos/sessions/${encodeURIComponent(sessionId)}/close`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  reviewSession: (sessionId: string, notes?: string) =>
    request<{ session: CashRegisterSession }>(`/api/v1/pos/sessions/${encodeURIComponent(sessionId)}/review`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    }),

  voidInvoice: (invoiceId: string, body: { reason: string; manager_pin?: string }) =>
    request<{ invoice: SalesInvoice }>(`/api/v1/pos/invoices/${encodeURIComponent(invoiceId)}/void`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  editInvoice: (
    invoiceId: string,
    body: {
      reason: string;
      manager_pin?: string;
      customer_id?: string | null;
      payment_method: 'CASH' | 'CARD' | 'CREDIT' | 'BANK';
      paid_tx?: string;
      lines: InvoiceLineInput[];
    }
  ) =>
    request<{ invoice: SalesInvoice }>(`/api/v1/pos/invoices/${encodeURIComponent(invoiceId)}/edit`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listStaff: () => request<{ staff: StaffMember[] }>('/api/v1/staff'),

  createCashier: (body: {
    full_name: string;
    email?: string;
    pin: string;
    can_void_invoice?: boolean;
    can_edit_invoice?: boolean;
  }) => request<{ member: StaffMember }>('/api/v1/staff/cashiers', { method: 'POST', body: JSON.stringify(body) }),

  updateCashier: (
    cashierId: string,
    body: {
      full_name?: string;
      pin?: string;
      can_void_invoice?: boolean;
      can_edit_invoice?: boolean;
      is_active?: boolean;
    }
  ) =>
    request<{ member: StaffMember }>(`/api/v1/staff/cashiers/${encodeURIComponent(cashierId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  createProduct: (body: {
    sku: string;
    barcode: string;
    name_ar: string;
    name_en?: string;
    category?: string;
    uom_ar?: string;
    uom_en?: string;
    cost_price: string;
    sale_price: string;
    tax_rate?: string;
    currency_code?: string;
    min_stock?: string;
    opening_qty?: string;
    warehouse_id?: string;
  }) => request<{ product: Product }>('/api/v1/products', { method: 'POST', body: JSON.stringify(body) }),

  importProducts: (items: Array<Record<string, string>>) =>
    request<{ importedCount: number; products: Product[] }>('/api/v1/products/import', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  adjustOrTransferStock: (body: {
    mode: 'ADJUSTMENT' | 'TRANSFER';
    product_id: string;
    warehouse_id: string;
    target_warehouse_id?: string;
    qty_delta: string;
    reason?: string;
  }) => request<{ ok: true }>('/api/v1/inventory/adjust-or-transfer', { method: 'POST', body: JSON.stringify(body) }),

  createWarehouse: (body: { code?: string; name_ar: string; name_en?: string }) =>
    request<{ warehouse: Warehouse }>('/api/v1/warehouses', { method: 'POST', body: JSON.stringify(body) }),

  createParty: (body: {
    party_type: 'CUSTOMER' | 'SUPPLIER';
    name_ar: string;
    name_en?: string;
    phone?: string;
    email?: string;
    tax_number?: string;
    credit_limit?: string;
  }) => request<{ party: Party }>('/api/v1/parties', { method: 'POST', body: JSON.stringify(body) }),

  createSale: (body: {
    branch_id?: string;
    warehouse_id?: string;
    session_id?: string | null;
    terminal_id?: string | null;
    customer_id?: string | null;
    doc_type: 'SALE' | 'RETURN';
    original_invoice_id?: string | null;
    currency_code?: string;
    exchange_rate?: string;
    payment_method: 'CASH' | 'CARD' | 'CREDIT' | 'BANK';
    paid_tx?: string;
    offline_ref?: string | null;
    idempotency_key: string;
    lines: InvoiceLineInput[];
  }) => request<{ invoice: SalesInvoice }>('/api/v1/sales', { method: 'POST', body: JSON.stringify(body) }),

  createPurchase: (body: {
    branch_id?: string;
    warehouse_id?: string;
    supplier_id: string;
    doc_type: 'PURCHASE' | 'RETURN';
    original_invoice_id?: string | null;
    currency_code?: string;
    exchange_rate?: string;
    payment_method: 'CASH' | 'BANK' | 'CREDIT';
    paid_tx?: string;
    idempotency_key: string;
    lines: InvoiceLineInput[];
  }) => request<{ invoice: PurchaseInvoice }>('/api/v1/purchases', { method: 'POST', body: JSON.stringify(body) }),

  recordPayment: (body: {
    party_type: 'CUSTOMER' | 'SUPPLIER';
    party_id: string;
    method: 'CASH' | 'BANK' | 'CARD';
    currency_code: string;
    settlement_rate?: string;
    historical_rate?: string;
    amount_tx: string;
    reference_no?: string;
    idempotency_key: string;
  }) => request<{ payment: PaymentRecord }>('/api/v1/payments', { method: 'POST', body: JSON.stringify(body) }),

  recordExpense: (body: {
    expense_account_id: string;
    payment_method: 'CASH' | 'BANK';
    currency_code: string;
    amount_tx: string;
    tax_rate?: string;
    description: string;
    idempotency_key: string;
  }) => request<{ expense: ExpenseRecord }>('/api/v1/expenses', { method: 'POST', body: JSON.stringify(body) }),

  createAccount: (body: { code: string; name_ar: string; name_en?: string; account_type: Account['account_type'] }) =>
    request<{ account: Account }>('/api/v1/accounts', { method: 'POST', body: JSON.stringify(body) }),

  createManualJournal: (body: {
    description: string;
    entry_date?: string;
    lines: Array<{ account_id: string; debit_base: string; credit_base: string; memo?: string }>;
  }) => request<{ journal: JournalEntry }>('/api/v1/journals', { method: 'POST', body: JSON.stringify(body) }),

  reverseJournal: (entryId: string, reason: string) =>
    request<{ journal: JournalEntry }>(`/api/v1/journals/${entryId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  updateCurrencyRate: (code: string, rate_to_base: string) =>
    request<{ currency: CurrencyRate }>(`/api/v1/currencies/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify({ rate_to_base }),
    }),

  upsertCurrency: (body: { code: string; name_ar: string; name_en: string; symbol: string; rate_to_base: string }) =>
    request<{ currency: CurrencyRate }>('/api/v1/currencies', { method: 'POST', body: JSON.stringify(body) }),

  pushSyncBatch: (operations: Array<{ idempotency_key: string; type: 'SALE'; payload: unknown }>) =>
    request<{ results: Array<{ idempotency_key: string; status: 'SYNCED' | 'FAILED'; invoice_no?: string; error?: string }> }>(
      '/api/v1/sync/push',
      { method: 'POST', body: JSON.stringify({ operations }) }
    ),

  exportBackup: () => request<Record<string, unknown>>('/api/v1/backup/export'),
};

