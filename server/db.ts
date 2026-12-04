import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDatabase(dbFilePath?: string): DatabaseSync {
  const target = dbFilePath ?? path.resolve(process.cwd(), 'data', 'powersoft.db');
  if (target !== ':memory:') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new DatabaseSync(target);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
  `);
  initSchema(db);
  return db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      base_currency TEXT NOT NULL DEFAULT 'YER',
      price_tax_mode TEXT NOT NULL DEFAULT 'EXCLUSIVE' CHECK (price_tax_mode IN ('EXCLUSIVE','INCLUSIVE')),
      valuation_method TEXT NOT NULL DEFAULT 'WAC' CHECK (valuation_method IN ('WAC','FIFO')),
      default_tax_rate TEXT NOT NULL DEFAULT '5.00',
      tax_number TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      email TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('OWNER','ACCOUNTANT','CASHIER','INVENTORY')),
      password_hash TEXT NOT NULL,
      preferred_lang TEXT NOT NULL DEFAULT 'ar' CHECK (preferred_lang IN ('ar','en')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, email)
    );

    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      UNIQUE (company_id, code)
    );

    CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      code TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      UNIQUE (company_id, code)
    );

    CREATE TABLE IF NOT EXISTS currencies (
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      symbol TEXT NOT NULL,
      rate_to_base TEXT NOT NULL,
      decimal_places INTEGER NOT NULL DEFAULT 2,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (company_id, code)
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK (account_type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
      normal_balance TEXT NOT NULL CHECK (normal_balance IN ('DEBIT','CREDIT')),
      system_role TEXT,
      is_control INTEGER NOT NULL DEFAULT 0,
      UNIQUE (company_id, code)
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      sku TEXT NOT NULL,
      barcode TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      uom_ar TEXT NOT NULL DEFAULT 'حبة',
      uom_en TEXT NOT NULL DEFAULT 'Piece',
      cost_price TEXT NOT NULL DEFAULT '0.00',
      sale_price TEXT NOT NULL DEFAULT '0.00',
      tax_rate TEXT NOT NULL DEFAULT '0.00',
      currency_code TEXT NOT NULL DEFAULT 'YER',
      min_stock TEXT NOT NULL DEFAULT '5.0000',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, sku),
      UNIQUE (company_id, barcode)
    );

    CREATE TABLE IF NOT EXISTS inventory_balances (
      company_id TEXT NOT NULL REFERENCES companies(id),
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      qty_on_hand TEXT NOT NULL DEFAULT '0.0000',
      avg_cost_base TEXT NOT NULL DEFAULT '0.0000',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (company_id, warehouse_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      movement_type TEXT NOT NULL,
      qty_delta TEXT NOT NULL,
      unit_cost_base TEXT NOT NULL,
      total_cost_base TEXT NOT NULL,
      reference_no TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS parties (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      party_type TEXT NOT NULL CHECK (party_type IN ('CUSTOMER','SUPPLIER')),
      code TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      tax_number TEXT NOT NULL DEFAULT '',
      credit_limit TEXT NOT NULL DEFAULT '0.00',
      balance_base TEXT NOT NULL DEFAULT '0.00',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, party_type, code)
    );

    CREATE TABLE IF NOT EXISTS journal_entries (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      entry_no TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status = 'POSTED'),
      reverses_entry_id TEXT REFERENCES journal_entries(id),
      total_debit_base TEXT NOT NULL,
      total_credit_base TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, entry_no)
    );

    CREATE TABLE IF NOT EXISTS journal_lines (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
      account_id TEXT NOT NULL REFERENCES accounts(id),
      party_type TEXT,
      party_id TEXT,
      currency_code TEXT NOT NULL,
      exchange_rate TEXT NOT NULL,
      debit_tx TEXT NOT NULL,
      credit_tx TEXT NOT NULL,
      debit_base TEXT NOT NULL,
      credit_base TEXT NOT NULL,
      memo TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS journal_reversals (
      company_id TEXT NOT NULL REFERENCES companies(id),
      original_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
      reversal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
      reason TEXT NOT NULL,
      reversed_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (company_id, original_entry_id),
      UNIQUE (company_id, reversal_entry_id),
      CHECK (original_entry_id <> reversal_entry_id)
    );

    CREATE TABLE IF NOT EXISTS sales_invoices (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
      invoice_no TEXT NOT NULL,
      doc_type TEXT NOT NULL CHECK (doc_type IN ('SALE','RETURN')),
      original_invoice_id TEXT REFERENCES sales_invoices(id),
      customer_id TEXT REFERENCES parties(id),
      currency_code TEXT NOT NULL,
      exchange_rate TEXT NOT NULL,
      price_tax_mode TEXT NOT NULL,
      subtotal_tx TEXT NOT NULL,
      discount_tx TEXT NOT NULL,
      tax_tx TEXT NOT NULL,
      total_tx TEXT NOT NULL,
      total_base TEXT NOT NULL,
      paid_tx TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'POSTED',
      journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
      offline_ref TEXT,
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, invoice_no),
      UNIQUE (company_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS sales_invoice_lines (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      qty TEXT NOT NULL,
      unit_price_tx TEXT NOT NULL,
      discount_tx TEXT NOT NULL,
      tax_rate TEXT NOT NULL,
      tax_tx TEXT NOT NULL,
      line_total_tx TEXT NOT NULL,
      cogs_base TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_invoices (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
      invoice_no TEXT NOT NULL,
      doc_type TEXT NOT NULL CHECK (doc_type IN ('PURCHASE','RETURN')),
      original_invoice_id TEXT REFERENCES purchase_invoices(id),
      supplier_id TEXT NOT NULL REFERENCES parties(id),
      currency_code TEXT NOT NULL,
      exchange_rate TEXT NOT NULL,
      subtotal_tx TEXT NOT NULL,
      tax_tx TEXT NOT NULL,
      total_tx TEXT NOT NULL,
      total_base TEXT NOT NULL,
      paid_tx TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, invoice_no),
      UNIQUE (company_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS purchase_invoice_lines (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      invoice_id TEXT NOT NULL REFERENCES purchase_invoices(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      qty TEXT NOT NULL,
      unit_cost_tx TEXT NOT NULL,
      tax_rate TEXT NOT NULL,
      tax_tx TEXT NOT NULL,
      line_total_tx TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      payment_no TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('INBOUND','OUTBOUND')),
      party_type TEXT NOT NULL CHECK (party_type IN ('CUSTOMER','SUPPLIER')),
      party_id TEXT NOT NULL REFERENCES parties(id),
      method TEXT NOT NULL CHECK (method IN ('CASH','BANK','CARD')),
      currency_code TEXT NOT NULL,
      exchange_rate TEXT NOT NULL,
      amount_tx TEXT NOT NULL,
      amount_base TEXT NOT NULL,
      fx_gain_loss_base TEXT NOT NULL DEFAULT '0.00',
      reference_no TEXT NOT NULL DEFAULT '',
      journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, payment_no),
      UNIQUE (company_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      expense_no TEXT NOT NULL,
      expense_account_id TEXT NOT NULL REFERENCES accounts(id),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH','BANK')),
      currency_code TEXT NOT NULL,
      exchange_rate TEXT NOT NULL,
      amount_tx TEXT NOT NULL,
      tax_tx TEXT NOT NULL,
      total_tx TEXT NOT NULL,
      total_base TEXT NOT NULL,
      description TEXT NOT NULL,
      journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (company_id, expense_no),
      UNIQUE (company_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS sync_idempotency_keys (
      company_id TEXT NOT NULL REFERENCES companies(id),
      idempotency_key TEXT NOT NULL,
      operation TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (company_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      hash_chain TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Immutability triggers on posted accounting ledger, reversals, stock movements, and audit logs
    CREATE TRIGGER IF NOT EXISTS trg_journal_entries_immutable_update
    BEFORE UPDATE ON journal_entries
    BEGIN
      SELECT RAISE(ABORT, 'POSTED journal_entries are strictly immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_journal_entries_immutable_delete
    BEFORE DELETE ON journal_entries
    BEGIN
      SELECT RAISE(ABORT, 'POSTED journal_entries cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_journal_lines_immutable_update
    BEFORE UPDATE ON journal_lines
    BEGIN
      SELECT RAISE(ABORT, 'POSTED journal_lines are strictly immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_journal_lines_immutable_delete
    BEFORE DELETE ON journal_lines
    BEGIN
      SELECT RAISE(ABORT, 'POSTED journal_lines cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_journal_reversals_immutable_update
    BEFORE UPDATE ON journal_reversals
    BEGIN
      SELECT RAISE(ABORT, 'journal_reversals are strictly immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_journal_reversals_immutable_delete
    BEFORE DELETE ON journal_reversals
    BEGIN
      SELECT RAISE(ABORT, 'journal_reversals cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_stock_movements_immutable_update
    BEFORE UPDATE ON stock_movements
    BEGIN
      SELECT RAISE(ABORT, 'stock_movements are strictly append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_stock_movements_immutable_delete
    BEFORE DELETE ON stock_movements
    BEGIN
      SELECT RAISE(ABORT, 'stock_movements cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_immutable_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs are strictly append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_immutable_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs cannot be deleted');
    END;
  `);
}
