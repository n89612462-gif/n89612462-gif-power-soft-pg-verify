export type Language = 'ar' | 'en';
export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type NormalBalance = 'DEBIT' | 'CREDIT';
export type PriceTaxMode = 'EXCLUSIVE' | 'INCLUSIVE';
export type ValuationMethod = 'WAC' | 'FIFO';
export type UserRole = 'OWNER' | 'ACCOUNTANT' | 'CASHIER' | 'INVENTORY';

export interface Company {
  id: string;
  name_ar: string;
  name_en: string;
  base_currency: string;
  price_tax_mode: PriceTaxMode;
  valuation_method: ValuationMethod;
  default_tax_rate: string;
  tax_number: string;
  is_demo: boolean;
  created_at: string;
}

export interface Branch {
  id: string;
  company_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  phone: string;
  address: string;
}

export interface Warehouse {
  id: string;
  company_id: string;
  branch_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  is_default: boolean;
}

export interface CurrencyRate {
  code: string;
  name_ar: string;
  name_en: string;
  symbol: string;
  rate_to_base: string;
  decimal_places: number;
  updated_at: string;
}

export interface Account {
  id: string;
  company_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  account_type: AccountType;
  normal_balance: NormalBalance;
  system_role: string | null;
  is_control: boolean;
  balance_base: string;
}

export interface Product {
  id: string;
  company_id: string;
  sku: string;
  barcode: string;
  name_ar: string;
  name_en: string;
  category: string;
  uom_ar: string;
  uom_en: string;
  cost_price: string;
  sale_price: string;
  tax_rate: string;
  currency_code: string;
  min_stock: string;
  qty_on_hand: string;
  avg_cost_base: string;
  is_active: boolean;
  is_demo: boolean;
}

export interface Party {
  id: string;
  company_id: string;
  party_type: 'CUSTOMER' | 'SUPPLIER';
  code: string;
  name_ar: string;
  name_en: string;
  phone: string;
  email: string;
  tax_number: string;
  credit_limit: string;
  balance_base: string;
  is_demo: boolean;
}

export interface InvoiceLineInput {
  product_id: string;
  qty: string;
  unit_price: string;
  discount_amount?: string;
  tax_rate?: string;
}

export interface SalesInvoice {
  id: string;
  company_id: string;
  branch_id: string;
  warehouse_id: string;
  session_id?: string | null;
  terminal_id?: string | null;
  cashier_id?: string | null;
  cashier_name?: string | null;
  invoice_no: string;
  doc_type: 'SALE' | 'RETURN';
  original_invoice_id: string | null;
  original_invoice_no?: string | null;
  customer_id: string | null;
  customer_name_ar: string;
  customer_name_en: string;
  currency_code: string;
  exchange_rate: string;
  price_tax_mode: PriceTaxMode;
  subtotal_tx: string;
  discount_tx: string;
  tax_tx: string;
  total_tx: string;
  total_base: string;
  paid_tx: string;
  payment_method: 'CASH' | 'CARD' | 'CREDIT' | 'BANK';
  status: 'POSTED' | 'VOIDED';
  journal_entry_id: string;
  offline_ref: string | null;
  idempotency_key: string;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  last_edited_at?: string | null;
  last_edited_by?: string | null;
  edit_reason?: string | null;
  created_at: string;
  lines?: SalesInvoiceLine[];
}

export interface SalesInvoiceLine {
  id: string;
  invoice_id: string;
  product_id: string;
  product_name_ar: string;
  product_name_en: string;
  qty: string;
  unit_price_tx: string;
  discount_tx: string;
  tax_rate: string;
  tax_tx: string;
  line_total_tx: string;
  cogs_base: string;
}

export interface PurchaseInvoiceLine {
  id: string;
  invoice_id: string;
  product_id: string;
  product_name_ar: string;
  product_name_en: string;
  qty: string;
  unit_cost_tx: string;
  tax_rate: string;
  tax_tx: string;
  line_total_tx: string;
}

export interface PurchaseInvoice {
  id: string;
  company_id: string;
  branch_id: string;
  warehouse_id: string;
  invoice_no: string;
  doc_type: 'PURCHASE' | 'RETURN';
  original_invoice_id: string | null;
  original_invoice_no?: string | null;
  supplier_id: string;
  supplier_name_ar: string;
  supplier_name_en: string;
  currency_code: string;
  exchange_rate: string;
  subtotal_tx: string;
  tax_tx: string;
  total_tx: string;
  total_base: string;
  paid_tx: string;
  payment_method: 'CASH' | 'BANK' | 'CREDIT';
  journal_entry_id: string;
  created_at: string;
  lines?: PurchaseInvoiceLine[];
}

export interface JournalLine {
  id: string;
  journal_entry_id: string;
  account_id: string;
  account_code: string;
  account_name_ar: string;
  account_name_en: string;
  party_type: 'CUSTOMER' | 'SUPPLIER' | null;
  party_id: string | null;
  currency_code: string;
  exchange_rate: string;
  debit_tx: string;
  credit_tx: string;
  debit_base: string;
  credit_base: string;
  memo: string;
}

export interface JournalEntry {
  id: string;
  company_id: string;
  entry_no: string;
  entry_date: string;
  source_type: string;
  source_id: string | null;
  description: string;
  status: 'POSTED';
  reversed_by_entry_id: string | null;
  reverses_entry_id: string | null;
  total_debit_base: string;
  total_credit_base: string;
  created_at: string;
  lines: JournalLine[];
}

export interface ExpenseRecord {
  id: string;
  company_id: string;
  branch_id: string;
  expense_no: string;
  expense_account_id: string;
  expense_account_name_ar: string;
  expense_account_name_en: string;
  payment_method: 'CASH' | 'BANK';
  currency_code: string;
  exchange_rate: string;
  amount_tx: string;
  tax_tx: string;
  total_tx: string;
  total_base: string;
  description: string;
  journal_entry_id: string;
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  company_id: string;
  payment_no: string;
  direction: 'INBOUND' | 'OUTBOUND';
  party_type: 'CUSTOMER' | 'SUPPLIER';
  party_id: string;
  party_name_ar: string;
  party_name_en: string;
  method: 'CASH' | 'BANK' | 'CARD';
  currency_code: string;
  exchange_rate: string;
  amount_tx: string;
  amount_base: string;
  fx_gain_loss_base: string;
  reference_no: string;
  journal_entry_id: string;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  company_id: string;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  session_id?: string | null;
  terminal_id?: string | null;
  cashier_id?: string | null;
  manager_override_by?: string | null;
  hash_chain: string;
  created_at: string;
}

export type ShiftLifecycleStatus =
  | 'PENDING_HANDOVER'
  | 'ACTIVE'
  | 'CLOSED_PENDING_AUDIT'
  | 'AUDITED_POSTED';

export interface CashRegisterSession {
  id: string;
  company_id: string;
  branch_id: string;
  warehouse_id: string;
  warehouse_name_ar?: string;
  warehouse_name_en?: string;
  terminal_id: string;
  terminal_name: string;
  cashier_id: string;
  cashier_name: string;
  session_no: string;
  status: ShiftLifecycleStatus;
  allow_credit_sales: boolean;
  allow_invoice_edit_void: boolean;
  max_discount_pct: string;
  opening_cash_base: string;
  closing_cash_counted_base: string | null;
  expected_cash_base: string;
  cash_variance_base: string;
  total_cash_sales_base: string;
  total_credit_sales_base: string;
  total_card_bank_sales_base: string;
  total_returns_base: string;
  invoice_count: number;
  notes: string;
  created_by?: string | null;
  blind_mode?: boolean;
  opened_at: string;
  closed_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
}

export interface CashierDirectoryItem {
  id: string;
  company_id: string;
  full_name: string;
  company_name_ar: string;
  company_name_en: string;
  base_currency: string;
  is_demo: boolean;
  can_void_invoice: boolean;
  can_edit_invoice: boolean;
}

export interface StaffMember {
  id: string;
  company_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  can_void_invoice: boolean;
  can_edit_invoice: boolean;
  is_active: boolean;
  created_at: string;
}

export interface StockMovement {
  id: string;
  company_id: string;
  warehouse_id: string;
  warehouse_name_ar: string;
  warehouse_name_en: string;
  product_id: string;
  product_name_ar: string;
  product_name_en: string;
  movement_type: 'OPENING' | 'PURCHASE' | 'PURCHASE_RETURN' | 'SALE' | 'SALE_RETURN' | 'ADJUSTMENT' | 'TRANSFER_IN' | 'TRANSFER_OUT';
  qty_delta: string;
  unit_cost_base: string;
  total_cost_base: string;
  reference_no: string;
  created_at: string;
}

export interface FinancialStatements {
  trial_balance: Array<{
    account_id: string;
    code: string;
    name_ar: string;
    name_en: string;
    account_type: AccountType;
    debit_base: string;
    credit_base: string;
    net_balance_base: string;
  }>;
  income_statement: {
    revenue_base: string;
    cogs_base: string;
    gross_profit_base: string;
    expenses_base: string;
    fx_net_base: string;
    net_income_base: string;
  };
  balance_sheet: {
    assets_base: string;
    liabilities_base: string;
    equity_base: string;
    net_income_base: string;
    liabilities_plus_equity_base: string;
    is_balanced: boolean;
    delta_base: string;
  };
}
