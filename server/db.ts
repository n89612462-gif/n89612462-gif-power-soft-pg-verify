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
      pin_hash TEXT,
      can_void_invoice INTEGER NOT NULL DEFAULT 0,
      can_edit_invoice INTEGER NOT NULL DEFAULT 0,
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

    CREATE TABLE IF NOT EXISTS cash_register_sessions (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
      terminal_id TEXT NOT NULL DEFAULT 'POS-01',
      terminal_name TEXT NOT NULL DEFAULT 'نقطة البيع الرئيسية / Main POS',
      shift_access_code_hash TEXT,
      cashier_id TEXT NOT NULL REFERENCES users(id),
      cashier_name TEXT NOT NULL,
      session_no TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_HANDOVER' CHECK (status IN ('PENDING_HANDOVER','ACTIVE','CLOSED_PENDING_AUDIT','AUDITED_POSTED')),
      allow_credit_sales INTEGER NOT NULL DEFAULT 1,
      allow_invoice_edit_void INTEGER NOT NULL DEFAULT 0,
      max_discount_pct TEXT NOT NULL DEFAULT '10.00',
      opening_cash_base TEXT NOT NULL DEFAULT '0.00',
      closing_cash_counted_base TEXT,
      expected_cash_base TEXT NOT NULL DEFAULT '0.00',
      cash_variance_base TEXT NOT NULL DEFAULT '0.00',
      total_cash_sales_base TEXT NOT NULL DEFAULT '0.00',
      total_credit_sales_base TEXT NOT NULL DEFAULT '0.00',
      total_card_bank_sales_base TEXT NOT NULL DEFAULT '0.00',
      total_returns_base TEXT NOT NULL DEFAULT '0.00',
      invoice_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT,
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      reviewed_by TEXT,
      reviewed_at TEXT,
      UNIQUE (company_id, session_no)
    );

    CREATE TABLE IF NOT EXISTS sales_invoices (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
      session_id TEXT,
      terminal_id TEXT,
      cashier_id TEXT,
      cashier_name TEXT,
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
      voided_at TEXT,
      voided_by TEXT,
      void_reason TEXT,
      last_edited_at TEXT,
      last_edited_by TEXT,
      edit_reason TEXT,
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
      session_id TEXT,
      terminal_id TEXT,
      cashier_id TEXT,
      manager_override_by TEXT,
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

  // Idempotent column migrations for existing persistent databases
  ensureColumn(db, 'users', 'pin_hash', 'TEXT');
  ensureColumn(db, 'users', 'can_void_invoice', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'users', 'can_edit_invoice', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn(db, 'sales_invoices', 'session_id', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'terminal_id', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'cashier_id', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'cashier_name', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'voided_at', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'voided_by', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'void_reason', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'last_edited_at', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'last_edited_by', 'TEXT');
  ensureColumn(db, 'sales_invoices', 'edit_reason', 'TEXT');

  ensureColumn(db, 'audit_logs', 'session_id', 'TEXT');
  ensureColumn(db, 'audit_logs', 'terminal_id', 'TEXT');
  ensureColumn(db, 'audit_logs', 'cashier_id', 'TEXT');
  ensureColumn(db, 'audit_logs', 'manager_override_by', 'TEXT');

  // Migrate legacy cash_register_sessions (OPEN/CLOSED/REVIEWED) to 4-state multi-terminal schema
  migrateCashSessionsTableIfLegacy(db);
}

function migrateCashSessionsTableIfLegacy(db: DatabaseSync): void {
  const tableRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'cash_register_sessions'")
    .get() as { sql: string } | undefined;
  if (!tableRow || tableRow.sql.includes('CLOSED_PENDING_AUDIT')) {
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE cash_register_sessions_v2 (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id),
        branch_id TEXT NOT NULL REFERENCES branches(id),
        warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
        terminal_id TEXT NOT NULL DEFAULT 'POS-01',
        terminal_name TEXT NOT NULL DEFAULT 'نقطة البيع الرئيسية / Main POS',
        shift_access_code_hash TEXT,
        cashier_id TEXT NOT NULL REFERENCES users(id),
        cashier_name TEXT NOT NULL,
        session_no TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING_HANDOVER' CHECK (status IN ('PENDING_HANDOVER','ACTIVE','CLOSED_PENDING_AUDIT','AUDITED_POSTED')),
        allow_credit_sales INTEGER NOT NULL DEFAULT 1,
        allow_invoice_edit_void INTEGER NOT NULL DEFAULT 0,
        max_discount_pct TEXT NOT NULL DEFAULT '10.00',
        opening_cash_base TEXT NOT NULL DEFAULT '0.00',
        closing_cash_counted_base TEXT,
        expected_cash_base TEXT NOT NULL DEFAULT '0.00',
        cash_variance_base TEXT NOT NULL DEFAULT '0.00',
        total_cash_sales_base TEXT NOT NULL DEFAULT '0.00',
        total_credit_sales_base TEXT NOT NULL DEFAULT '0.00',
        total_card_bank_sales_base TEXT NOT NULL DEFAULT '0.00',
        total_returns_base TEXT NOT NULL DEFAULT '0.00',
        invoice_count INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_by TEXT,
        opened_at TEXT NOT NULL,
        closed_at TEXT,
        reviewed_by TEXT,
        reviewed_at TEXT,
        UNIQUE (company_id, session_no)
      );

      INSERT INTO cash_register_sessions_v2 (
        id, company_id, branch_id, warehouse_id, terminal_id, terminal_name, shift_access_code_hash,
        cashier_id, cashier_name, session_no, status, allow_credit_sales, allow_invoice_edit_void, max_discount_pct,
        opening_cash_base, closing_cash_counted_base, expected_cash_base, cash_variance_base,
        total_cash_sales_base, total_credit_sales_base, total_card_bank_sales_base, total_returns_base,
        invoice_count, notes, created_by, opened_at, closed_at, reviewed_by, reviewed_at
      )
      SELECT
        id, company_id, branch_id, warehouse_id, 'POS-01', 'نقطة البيع الرئيسية / Main POS', NULL,
        cashier_id, cashier_name, session_no,
        CASE status
          WHEN 'OPEN' THEN 'ACTIVE'
          WHEN 'CLOSED' THEN 'CLOSED_PENDING_AUDIT'
          WHEN 'REVIEWED' THEN 'AUDITED_POSTED'
          ELSE 'ACTIVE'
        END,
        1, 0, '10.00',
        opening_cash_base, closing_cash_counted_base, expected_cash_base, cash_variance_base,
        total_cash_sales_base, total_credit_sales_base, total_card_bank_sales_base, total_returns_base,
        invoice_count, notes, NULL, opened_at, closed_at, reviewed_by, reviewed_at
      FROM cash_register_sessions;

      DROP TABLE cash_register_sessions;
      ALTER TABLE cash_register_sessions_v2 RENAME TO cash_register_sessions;
    `);
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
