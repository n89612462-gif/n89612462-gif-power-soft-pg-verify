import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  calculateLineTotals,
  calculateRealizedFxDifference,
  calculateWeightedAverageCost,
  d,
  normalizeBarcodeInput,
  roundMoney,
  roundQty,
  validateJournalBalance,
} from '../src/shared/accounting.ts';
import type {
  Account,
  AccountType,
  AuditLogRecord,
  Branch,
  Company,
  CurrencyRate,
  ExpenseRecord,
  FinancialStatements,
  InvoiceLineInput,
  JournalEntry,
  JournalLine,
  Party,
  PaymentRecord,
  PriceTaxMode,
  Product,
  PurchaseInvoice,
  SalesInvoice,
  SalesInvoiceLine,
  StockMovement,
  UserRole,
  Warehouse,
} from '../src/shared/types.ts';
import { hashPassword, newId, verifyPassword } from './auth.ts';

const DEFAULT_COA: Array<{
  code: string;
  name_ar: string;
  name_en: string;
  type: AccountType;
  normal: 'DEBIT' | 'CREDIT';
  role: string | null;
  control?: boolean;
}> = [
  { code: '1010', name_ar: 'الصندوق الرئيسي (نقد)', name_en: 'Main Cash Drawer', type: 'ASSET', normal: 'DEBIT', role: 'CASH' },
  { code: '1020', name_ar: 'الحساب البنكي', name_en: 'Bank Account', type: 'ASSET', normal: 'DEBIT', role: 'BANK' },
  { code: '1100', name_ar: 'العملاء (الذمم المدينة)', name_en: 'Accounts Receivable', type: 'ASSET', normal: 'DEBIT', role: 'AR', control: true },
  { code: '1200', name_ar: 'المخزون السلعي', name_en: 'Inventory Asset', type: 'ASSET', normal: 'DEBIT', role: 'INVENTORY' },
  { code: '1300', name_ar: 'ضريبة المدخلات المستردة', name_en: 'Input VAT Recoverable', type: 'ASSET', normal: 'DEBIT', role: 'INPUT_VAT' },
  { code: '2100', name_ar: 'الموردون (الذمم الدائنة)', name_en: 'Accounts Payable', type: 'LIABILITY', normal: 'CREDIT', role: 'AP', control: true },
  { code: '2200', name_ar: 'ضريبة المخرجات المستحقة', name_en: 'Output VAT Payable', type: 'LIABILITY', normal: 'CREDIT', role: 'OUTPUT_VAT' },
  { code: '3000', name_ar: 'رأس المال', name_en: 'Owner Capital', type: 'EQUITY', normal: 'CREDIT', role: 'CAPITAL' },
  { code: '4000', name_ar: 'إيرادات المبيعات', name_en: 'Sales Revenue', type: 'REVENUE', normal: 'CREDIT', role: 'SALES_REV' },
  { code: '4100', name_ar: 'مردودات المبيعات', name_en: 'Sales Returns', type: 'REVENUE', normal: 'DEBIT', role: 'SALES_RETURNS' },
  { code: '4200', name_ar: 'أرباح فروق العملة المحققة', name_en: 'Realized FX Gain', type: 'REVENUE', normal: 'CREDIT', role: 'FX_GAIN' },
  { code: '5000', name_ar: 'تكلفة البضاعة المباعة', name_en: 'Cost of Goods Sold', type: 'EXPENSE', normal: 'DEBIT', role: 'COGS' },
  { code: '5100', name_ar: 'فروق تكلفة المشتريات والمرتجعات', name_en: 'Purchase Cost Variance', type: 'EXPENSE', normal: 'DEBIT', role: 'COST_VARIANCE' },
  { code: '5200', name_ar: 'تسويات وعجز المخزون', name_en: 'Inventory Adjustments', type: 'EXPENSE', normal: 'DEBIT', role: 'INV_ADJUST' },
  { code: '6100', name_ar: 'مصروف الإيجار والمرافق', name_en: 'Rent & Utilities Expense', type: 'EXPENSE', normal: 'DEBIT', role: 'EXP_RENT' },
  { code: '6200', name_ar: 'الرواتب والأجور', name_en: 'Salaries & Wages Expense', type: 'EXPENSE', normal: 'DEBIT', role: 'EXP_SALARIES' },
  { code: '6300', name_ar: 'مصروفات تشغيلية عامة', name_en: 'General Operating Expenses', type: 'EXPENSE', normal: 'DEBIT', role: 'EXP_GENERAL' },
  { code: '6400', name_ar: 'خسائر فروق العملة المحققة', name_en: 'Realized FX Loss', type: 'EXPENSE', normal: 'DEBIT', role: 'FX_LOSS' },
  { code: '6500', name_ar: 'فروق التقريب', name_en: 'Rounding Differences', type: 'EXPENSE', normal: 'DEBIT', role: 'ROUNDING' },
];

export class ErpService {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private withTx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  private appendAudit(
    companyId: string,
    actorEmail: string,
    action: string,
    entityType: string,
    entityId: string,
    summary: string
  ): void {
    const prev = this.db
      .prepare('SELECT hash_chain FROM audit_logs WHERE company_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(companyId) as { hash_chain: string } | undefined;
    const prevHash = prev?.hash_chain ?? 'GENESIS';
    const now = new Date().toISOString();
    const hash = crypto
      .createHash('sha256')
      .update(`${prevHash}|${companyId}|${actorEmail}|${action}|${entityType}|${entityId}|${now}`)
      .digest('hex');

    this.db
      .prepare(
        `INSERT INTO audit_logs (id, company_id, actor_email, action, entity_type, entity_id, summary, hash_chain, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(newId(), companyId, actorEmail, action, entityType, entityId, summary, hash, now);
  }

  private getAccountByRole(companyId: string, role: string): Account {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE company_id = ? AND system_role = ? LIMIT 1')
      .get(companyId, role) as Account | undefined;
    if (!row) throw new Error(`Missing system GL account for role ${role}`);
    return row;
  }

  private nextDocNumber(companyId: string, table: 'journal_entries' | 'sales_invoices' | 'purchase_invoices' | 'payments' | 'expenses', col: string, prefix: string): string {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE company_id = ?`)
      .get(companyId) as { cnt: number };
    const seq = (row?.cnt ?? 0) + 1;
    return `${prefix}-${String(seq).padStart(5, '0')}`;
  }

  private postBalancedJournalInternal(params: {
    companyId: string;
    sourceType: string;
    sourceId: string | null;
    description: string;
    createdBy: string;
    entryDate?: string;
    reversesEntryId?: string | null;
    lines: Array<{
      accountId: string;
      partyType?: 'CUSTOMER' | 'SUPPLIER' | null;
      partyId?: string | null;
      currencyCode: string;
      exchangeRate: string;
      debitTx: string;
      creditTx: string;
      debitBase: string;
      creditBase: string;
      memo?: string;
    }>;
  }): JournalEntry {
    const check = validateJournalBalance(
      params.lines.map((l) => ({ debit_base: l.debitBase, credit_base: l.creditBase }))
    );

    const finalLines = [...params.lines];
    if (!check.isBalanced) {
      const diff = d(check.diffBase);
      // Absorb tiny <= 0.05 rounding residual into ROUNDING account; reject anything larger
      if (diff.abs().lte(d('0.05')) && !diff.eq(0)) {
        const roundingAcc = this.getAccountByRole(params.companyId, 'ROUNDING');
        if (diff.gt(0)) {
          finalLines.push({
            accountId: roundingAcc.id,
            currencyCode: 'BASE',
            exchangeRate: '1',
            debitTx: '0.00',
            creditTx: diff.toFixed(2),
            debitBase: '0.00',
            creditBase: diff.toFixed(2),
            memo: 'FX/Tax Rounding Residual',
          });
        } else {
          finalLines.push({
            accountId: roundingAcc.id,
            currencyCode: 'BASE',
            exchangeRate: '1',
            debitTx: diff.abs().toFixed(2),
            creditTx: '0.00',
            debitBase: diff.abs().toFixed(2),
            creditBase: '0.00',
            memo: 'FX/Tax Rounding Residual',
          });
        }
      } else {
        throw new Error(
          `Unbalanced journal entry rejected: Debits=${check.totalDebitBase}, Credits=${check.totalCreditBase}`
        );
      }
    }

    const recheck = validateJournalBalance(
      finalLines.map((l) => ({ debit_base: l.debitBase, credit_base: l.creditBase }))
    );
    if (!recheck.isBalanced) {
      throw new Error('Journal entry failed final balance verification');
    }

    const entryId = newId();
    const entryNo = this.nextDocNumber(params.companyId, 'journal_entries', 'entry_no', 'JRN');
    const now = new Date().toISOString();
    const entryDate = params.entryDate ?? now.slice(0, 10);

    this.db
      .prepare(
        `INSERT INTO journal_entries (
          id, company_id, entry_no, entry_date, source_type, source_id, description,
          status, reverses_entry_id, total_debit_base, total_credit_base, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, ?, ?)`
      )
      .run(
        entryId,
        params.companyId,
        entryNo,
        entryDate,
        params.sourceType,
        params.sourceId,
        params.description,
        params.reversesEntryId ?? null,
        recheck.totalDebitBase,
        recheck.totalCreditBase,
        params.createdBy,
        now
      );

    const insertLine = this.db.prepare(
      `INSERT INTO journal_lines (
        id, company_id, journal_entry_id, account_id, party_type, party_id,
        currency_code, exchange_rate, debit_tx, credit_tx, debit_base, credit_base, memo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const line of finalLines) {
      insertLine.run(
        newId(),
        params.companyId,
        entryId,
        line.accountId,
        line.partyType ?? null,
        line.partyId ?? null,
        line.currencyCode,
        line.exchangeRate,
        roundMoney(line.debitTx),
        roundMoney(line.creditTx),
        roundMoney(line.debitBase),
        roundMoney(line.creditBase),
        line.memo ?? ''
      );
    }

    return this.getJournalEntryById(params.companyId, entryId)!;
  }

  private seedCompanyDefaults(params: {
    companyId: string;
    nameAr: string;
    nameEn: string;
    baseCurrency: string;
    taxMode: PriceTaxMode;
    taxRate: string;
    taxNumber: string;
    isDemo: boolean;
    ownerEmail: string;
    ownerName: string;
    ownerPassword: string;
  }): { company: Company; branch: Branch; warehouse: Warehouse; userId: string } {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO companies (id, name_ar, name_en, base_currency, price_tax_mode, valuation_method, default_tax_rate, tax_number, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, 'WAC', ?, ?, ?, ?)`
      )
      .run(
        params.companyId,
        params.nameAr,
        params.nameEn,
        params.baseCurrency,
        params.taxMode,
        roundMoney(params.taxRate),
        params.taxNumber,
        params.isDemo ? 1 : 0,
        now
      );

    const branchId = newId();
    this.db
      .prepare(
        `INSERT INTO branches (id, company_id, code, name_ar, name_en, phone, address)
         VALUES (?, ?, 'BR-01', 'الفرع الرئيسي', 'Main Branch', '+967 1 200 300', 'المركز التجاري - الشارع الرئيسي')`
      )
      .run(branchId, params.companyId);

    const whId = newId();
    this.db
      .prepare(
        `INSERT INTO warehouses (id, company_id, branch_id, code, name_ar, name_en, is_default)
         VALUES (?, ?, ?, 'WH-01', 'المستودع الرئيسي', 'Main Warehouse', 1)`
      )
      .run(whId, params.companyId, branchId);

    const defaultCurrencies = [
      { code: 'YER', name_ar: 'ريال يمني', name_en: 'Yemeni Rial', symbol: 'ر.ي', rate: params.baseCurrency === 'YER' ? '1.0000' : '0.0019' },
      { code: 'SAR', name_ar: 'ريال سعودي', name_en: 'Saudi Riyal', symbol: 'ر.س', rate: params.baseCurrency === 'SAR' ? '1.0000' : params.baseCurrency === 'YER' ? '141.0000' : '0.2667' },
      { code: 'USD', name_ar: 'دولار أمريكي', name_en: 'US Dollar', symbol: '$', rate: params.baseCurrency === 'USD' ? '1.0000' : params.baseCurrency === 'YER' ? '530.0000' : '3.7500' },
    ];
    for (const c of defaultCurrencies) {
      this.db
        .prepare(
          `INSERT INTO currencies (company_id, code, name_ar, name_en, symbol, rate_to_base, decimal_places, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 2, ?)`
        )
        .run(params.companyId, c.code, c.name_ar, c.name_en, c.symbol, c.rate, now);
    }

    for (const acc of DEFAULT_COA) {
      this.db
        .prepare(
          `INSERT INTO accounts (id, company_id, code, name_ar, name_en, account_type, normal_balance, system_role, is_control)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId(),
          params.companyId,
          acc.code,
          acc.name_ar,
          acc.name_en,
          acc.type,
          acc.normal,
          acc.role,
          acc.control ? 1 : 0
        );
    }

    const userId = newId();
    this.db
      .prepare(
        `INSERT INTO users (id, company_id, email, full_name, role, password_hash, preferred_lang, is_active, created_at)
         VALUES (?, ?, ?, ?, 'OWNER', ?, 'ar', 1, ?)`
      )
      .run(userId, params.companyId, params.ownerEmail.toLowerCase(), params.ownerName, hashPassword(params.ownerPassword), now);

    const company = this.getCompany(params.companyId)!;
    const branch = this.db.prepare('SELECT * FROM branches WHERE id = ?').get(branchId) as unknown as Branch;
    const warehouse = this.db.prepare('SELECT * FROM warehouses WHERE id = ?').get(whId) as unknown as Warehouse;
    return { company, branch, warehouse, userId };
  }

  ensureDemoWorkspace(): { companyId: string; demoEmail: string } {
    const existing = this.db
      .prepare('SELECT id FROM companies WHERE is_demo = 1 LIMIT 1')
      .get() as { id: string } | undefined;

    if (existing) {
      return { companyId: existing.id, demoEmail: 'demo@powersoft.app' };
    }

    return this.withTx(() => {
      const companyId = 'demo-company-al-nukhba';
      const { branch, warehouse } = this.seedCompanyDefaults({
        companyId,
        nameAr: 'شركة النخبة للتجارة (بيئة تجريبية)',
        nameEn: 'Al-Nukhba Trading Co. (Demo)',
        baseCurrency: 'YER',
        taxMode: 'EXCLUSIVE',
        taxRate: '5.00',
        taxNumber: '310456789000003',
        isDemo: true,
        ownerEmail: 'demo@powersoft.app',
        ownerName: 'أحمد المنصور',
        ownerPassword: 'DemoUser#2026',
      });

      // Add a second warehouse for multi-warehouse transfers
      const storeWhId = newId();
      this.db
        .prepare(
          `INSERT INTO warehouses (id, company_id, branch_id, code, name_ar, name_en, is_default)
           VALUES (?, ?, ?, 'WH-02', 'معرض البيع المباشر', 'Retail Storefront', 0)`
        )
        .run(storeWhId, companyId, branch.id);

      // Opening Cash & Bank Capital
      const cashAcc = this.getAccountByRole(companyId, 'CASH');
      const bankAcc = this.getAccountByRole(companyId, 'BANK');
      const capAcc = this.getAccountByRole(companyId, 'CAPITAL');
      this.postBalancedJournalInternal({
        companyId,
        sourceType: 'OPENING_BALANCE',
        sourceId: companyId,
        description: 'رصيد افتتاحي للنقدية والبنك / Opening Cash & Bank Capital',
        createdBy: 'demo@powersoft.app',
        lines: [
          { accountId: cashAcc.id, currencyCode: 'YER', exchangeRate: '1.0000', debitTx: '750000.00', creditTx: '0.00', debitBase: '750000.00', creditBase: '0.00', memo: 'Opening Cash' },
          { accountId: bankAcc.id, currencyCode: 'YER', exchangeRate: '1.0000', debitTx: '1250000.00', creditTx: '0.00', debitBase: '1250000.00', creditBase: '0.00', memo: 'Opening Bank' },
          { accountId: capAcc.id, currencyCode: 'YER', exchangeRate: '1.0000', debitTx: '0.00', creditTx: '2000000.00', debitBase: '0.00', creditBase: '2000000.00', memo: 'Owner Capital' },
        ],
      });

      // Demo Customers & Suppliers
      const cust1 = this.createPartyInternal(companyId, 'demo@powersoft.app', {
        party_type: 'CUSTOMER',
        code: 'CUST-001',
        name_ar: 'سوبرماركت السلام',
        name_en: 'Al-Salam Supermarket',
        phone: '+967 770 112 233',
        email: 'orders@alsalam.ye',
        credit_limit: '500000.00',
        is_demo: true,
      });
      this.createPartyInternal(companyId, 'demo@powersoft.app', {
        party_type: 'CUSTOMER',
        code: 'CUST-002',
        name_ar: 'بقالة الأمل الحديثة',
        name_en: 'Al-Amal Modern Grocery',
        phone: '+967 771 445 566',
        credit_limit: '250000.00',
        is_demo: true,
      });
      const sup1 = this.createPartyInternal(companyId, 'demo@powersoft.app', {
        party_type: 'SUPPLIER',
        code: 'SUP-001',
        name_ar: 'الشركة الوطنية للاستيراد',
        name_en: 'National Import & Supply Co.',
        phone: '+967 1 555 800',
        tax_number: '30011223344',
        is_demo: true,
      });
      this.createPartyInternal(companyId, 'demo@powersoft.app', {
        party_type: 'SUPPLIER',
        code: 'SUP-002',
        name_ar: 'مؤسسة الخليج للمواد الغذائية',
        name_en: 'Gulf Foodstuffs Corp.',
        phone: '+966 11 400 9000',
        is_demo: true,
      });

      // Demo Products with Opening Inventory
      const demoProducts = [
        { sku: 'GR-1001', barcode: '6291001001011', name_ar: 'أرز بسمتي فاخر 5 كجم', name_en: 'Basmati Rice 5kg', category: 'مواد غذائية / Groceries', uom_ar: 'كيس', uom_en: 'Bag', cost: '4200.00', sale: '5000.00', qty: '45' },
        { sku: 'GR-1002', barcode: '6291001001028', name_ar: 'زيت طبخ نباتي 1.8 لتر', name_en: 'Vegetable Cooking Oil 1.8L', category: 'زيوت / Oils', uom_ar: 'عبوة', uom_en: 'Bottle', cost: '2100.00', sale: '2600.00', qty: '60' },
        { sku: 'GR-1003', barcode: '6291001001035', name_ar: 'سكر أبيض ناعم 2 كجم', name_en: 'Fine White Sugar 2kg', category: 'مواد غذائية / Groceries', uom_ar: 'كيس', uom_en: 'Bag', cost: '1400.00', sale: '1800.00', qty: '80' },
        { sku: 'BV-2001', barcode: '6291001002018', name_ar: 'شاي أحمر سيلاني 400 جم', name_en: 'Ceylon Black Tea 400g', category: 'مشروبات / Beverages', uom_ar: 'علبة', uom_en: 'Box', cost: '1900.00', sale: '2400.00', qty: '50' },
        { sku: 'BV-2002', barcode: '6291001002025', name_ar: 'بن عربي محمص وسط 500 جم', name_en: 'Roasted Arabic Coffee 500g', category: 'مشروبات / Beverages', uom_ar: 'عبوة', uom_en: 'Pack', cost: '3800.00', sale: '4800.00', qty: '30' },
        { sku: 'DY-3001', barcode: '6291001003015', name_ar: 'حليب مجفف كامل الدسم 900 جم', name_en: 'Whole Milk Powder 900g', category: 'ألبان / Dairy', uom_ar: 'علبة', uom_en: 'Tin', cost: '3200.00', sale: '3900.00', qty: '35' },
        { sku: 'BV-2003', barcode: '6291001002032', name_ar: 'مياه معدنية كرتون 24 عبوة', name_en: 'Mineral Water Carton 24x330ml', category: 'مشروبات / Beverages', uom_ar: 'كرتون', uom_en: 'Carton', cost: '1600.00', sale: '2100.00', qty: '100' },
        { sku: 'OL-4001', barcode: '6291001004012', name_ar: 'زيت زيتون بكر ممتاز 750 مل', name_en: 'Extra Virgin Olive Oil 750ml', category: 'زيوت / Oils', uom_ar: 'زجاجة', uom_en: 'Bottle', cost: '4900.00', sale: '6200.00', qty: '24' },
      ];

      const createdProducts: Product[] = [];
      for (const p of demoProducts) {
        createdProducts.push(
          this.createProductInternal(companyId, 'demo@powersoft.app', {
            sku: p.sku,
            barcode: p.barcode,
            name_ar: p.name_ar,
            name_en: p.name_en,
            category: p.category,
            uom_ar: p.uom_ar,
            uom_en: p.uom_en,
            cost_price: p.cost,
            sale_price: p.sale,
            tax_rate: '5.00',
            currency_code: 'YER',
            min_stock: '10',
            opening_qty: p.qty,
            warehouse_id: warehouse.id,
            is_demo: true,
          })
        );
      }

      // Seed 1 sample Purchase + 1 sample Cash Sale + 1 sample Credit Sale so reports are immediately rich
      this.createPurchaseInternal(companyId, 'demo@powersoft.app', {
        branch_id: branch.id,
        warehouse_id: warehouse.id,
        supplier_id: sup1.id,
        doc_type: 'PURCHASE',
        currency_code: 'YER',
        payment_method: 'CREDIT',
        paid_tx: '0.00',
        idempotency_key: 'demo-pur-001',
        lines: [
          { product_id: createdProducts[0].id, qty: '10', unit_price: '4200.00', tax_rate: '5.00' },
          { product_id: createdProducts[1].id, qty: '15', unit_price: '2100.00', tax_rate: '5.00' },
        ],
      });

      this.createSaleInternal(companyId, 'demo@powersoft.app', {
        branch_id: branch.id,
        warehouse_id: warehouse.id,
        customer_id: cust1.id,
        doc_type: 'SALE',
        currency_code: 'YER',
        payment_method: 'CREDIT',
        paid_tx: '20000.00',
        idempotency_key: 'demo-sale-001',
        lines: [
          { product_id: createdProducts[0].id, qty: '5', unit_price: '5000.00', tax_rate: '5.00' },
          { product_id: createdProducts[4].id, qty: '3', unit_price: '4800.00', tax_rate: '5.00' },
        ],
      });

      this.createSaleInternal(companyId, 'demo@powersoft.app', {
        branch_id: branch.id,
        warehouse_id: warehouse.id,
        customer_id: null,
        doc_type: 'SALE',
        currency_code: 'YER',
        payment_method: 'CASH',
        paid_tx: '11970.00',
        idempotency_key: 'demo-sale-002',
        lines: [
          { product_id: createdProducts[2].id, qty: '4', unit_price: '1800.00', tax_rate: '5.00' },
          { product_id: createdProducts[6].id, qty: '2', unit_price: '2100.00', tax_rate: '5.00' },
        ],
      });

      this.appendAudit(companyId, 'system', 'SEED_DEMO', 'COMPANY', companyId, 'Initialized isolated demo company & sample transactions');
      return { companyId, demoEmail: 'demo@powersoft.app' };
    });
  }

  registerCompanyAndUser(input: {
    company_name_ar: string;
    company_name_en: string;
    base_currency: string;
    price_tax_mode: PriceTaxMode;
    default_tax_rate: string;
    full_name: string;
    email: string;
    password: string;
    opening_cash?: string;
  }): { company: Company; user: { id: string; email: string; full_name: string; role: UserRole; company_id: string } } {
    if (!input.email.includes('@') || input.password.length < 6) {
      throw new Error('Valid email and password (min 6 chars) are required');
    }

    return this.withTx(() => {
      const companyId = newId();
      const { userId } = this.seedCompanyDefaults({
        companyId,
        nameAr: input.company_name_ar.trim(),
        nameEn: (input.company_name_en || input.company_name_ar).trim(),
        baseCurrency: input.base_currency || 'YER',
        taxMode: input.price_tax_mode || 'EXCLUSIVE',
        taxRate: input.default_tax_rate || '5.00',
        taxNumber: '',
        isDemo: false,
        ownerEmail: input.email.trim().toLowerCase(),
        ownerName: input.full_name.trim(),
        ownerPassword: input.password,
      });

      const opening = d(input.opening_cash || '0');
      if (opening.gt(0)) {
        const cashAcc = this.getAccountByRole(companyId, 'CASH');
        const capAcc = this.getAccountByRole(companyId, 'CAPITAL');
        const amt = opening.toFixed(2);
        this.postBalancedJournalInternal({
          companyId,
          sourceType: 'OPENING_BALANCE',
          sourceId: companyId,
          description: 'رأس المال الافتتاحي / Opening Cash Capital',
          createdBy: input.email.trim().toLowerCase(),
          lines: [
            { accountId: cashAcc.id, currencyCode: input.base_currency || 'YER', exchangeRate: '1.0000', debitTx: amt, creditTx: '0.00', debitBase: amt, creditBase: '0.00', memo: 'Opening Cash' },
            { accountId: capAcc.id, currencyCode: input.base_currency || 'YER', exchangeRate: '1.0000', debitTx: '0.00', creditTx: amt, debitBase: '0.00', creditBase: amt, memo: 'Owner Capital' },
          ],
        });
      }

      this.appendAudit(companyId, input.email.trim().toLowerCase(), 'CREATE_COMPANY', 'COMPANY', companyId, `Registered company ${input.company_name_en}`);

      return {
        company: this.getCompany(companyId)!,
        user: {
          id: userId,
          email: input.email.trim().toLowerCase(),
          full_name: input.full_name.trim(),
          role: 'OWNER',
          company_id: companyId,
        },
      };
    });
  }

  authenticateUser(email: string, password: string, companyId?: string): {
    user: { id: string; email: string; full_name: string; role: UserRole; company_id: string };
    company: Company;
  } {
    const query = companyId
      ? this.db.prepare('SELECT * FROM users WHERE email = ? AND company_id = ? AND is_active = 1 LIMIT 1')
      : this.db.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1 LIMIT 1');
    const userRow = (companyId ? query.get(email.trim().toLowerCase(), companyId) : query.get(email.trim().toLowerCase())) as
      | { id: string; company_id: string; email: string; full_name: string; role: UserRole; password_hash: string }
      | undefined;

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      throw new Error('Invalid email or password');
    }
    const company = this.getCompany(userRow.company_id)!;
    return {
      user: {
        id: userRow.id,
        email: userRow.email,
        full_name: userRow.full_name,
        role: userRow.role,
        company_id: userRow.company_id,
      },
      company,
    };
  }

  listCompanies(): Array<Pick<Company, 'id' | 'name_ar' | 'name_en' | 'base_currency' | 'is_demo'>> {
    const rows = this.db
      .prepare('SELECT id, name_ar, name_en, base_currency, is_demo FROM companies ORDER BY is_demo ASC, created_at DESC')
      .all() as Array<{ id: string; name_ar: string; name_en: string; base_currency: string; is_demo: number }>;
    return rows.map((r) => ({ ...r, is_demo: Boolean(r.is_demo) }));
  }

  getCompany(companyId: string): Company | null {
    const row = this.db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId) as
      | (Omit<Company, 'is_demo'> & { is_demo: number })
      | undefined;
    return row ? { ...row, is_demo: Boolean(row.is_demo) } : null;
  }

  getWorkspaceBootstrap(companyId: string) {
    const company = this.getCompany(companyId);
    if (!company) throw new Error('Company not found');
    const branches = this.db.prepare('SELECT * FROM branches WHERE company_id = ? ORDER BY code').all(companyId) as unknown as Branch[];
    const warehouses = (this.db.prepare('SELECT * FROM warehouses WHERE company_id = ? ORDER BY is_default DESC, code').all(companyId) as Array<Omit<Warehouse, 'is_default'> & { is_default: number }>).map(
      (w) => ({ ...w, is_default: Boolean(w.is_default) })
    );
    const currencies = this.db.prepare('SELECT * FROM currencies WHERE company_id = ? ORDER BY code').all(companyId) as unknown as CurrencyRate[];
    const defaultWhId = warehouses.find((w) => w.is_default)?.id ?? warehouses[0]?.id ?? '';
    const products = this.listProducts(companyId, defaultWhId);
    const parties = this.listParties(companyId);
    const accounts = this.listAccountsWithBalances(companyId);
    const sales = this.listSales(companyId);
    const purchases = this.listPurchases(companyId);
    const payments = this.listPayments(companyId);
    const expenses = this.listExpenses(companyId);
    const journals = this.listJournalEntries(companyId);
    const movements = this.listStockMovements(companyId);
    const auditLogs = this.listAuditLogs(companyId);
    const statements = this.getFinancialStatements(companyId);

    return {
      company,
      branches,
      warehouses,
      currencies,
      products,
      parties,
      accounts,
      sales,
      purchases,
      payments,
      expenses,
      journals,
      movements,
      auditLogs,
      statements,
      storageAdapter: {
        engine: 'SQLite 3 (Local Persistent ACID Adapter)',
        pgMigrationDir: 'db/postgres/migrations/',
        immutabilityTriggersActive: true,
      },
    };
  }

  listProducts(companyId: string, warehouseId?: string): Product[] {
    const whId =
      warehouseId ||
      ((this.db.prepare('SELECT id FROM warehouses WHERE company_id = ? ORDER BY is_default DESC LIMIT 1').get(companyId) as { id: string } | undefined)?.id ?? '');
    const rows = this.db
      .prepare(
        `SELECT p.*,
                COALESCE(ib.qty_on_hand, '0.0000') AS qty_on_hand,
                COALESCE(ib.avg_cost_base, p.cost_price) AS avg_cost_base
         FROM products p
         LEFT JOIN inventory_balances ib
           ON ib.company_id = p.company_id AND ib.product_id = p.id AND ib.warehouse_id = ?
         WHERE p.company_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(whId, companyId) as Array<Omit<Product, 'is_active' | 'is_demo'> & { is_active: number; is_demo: number }>;

    return rows.map((r) => ({ ...r, is_active: Boolean(r.is_active), is_demo: Boolean(r.is_demo) }));
  }

  createProduct(
    companyId: string,
    actorEmail: string,
    input: Parameters<ErpService['createProductInternal']>[2]
  ): Product {
    return this.withTx(() => this.createProductInternal(companyId, actorEmail, input));
  }

  private createProductInternal(
    companyId: string,
    actorEmail: string,
    input: {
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
      is_demo?: boolean;
    }
  ): Product {
    const id = newId();
    const now = new Date().toISOString();
    const sku = input.sku.trim();
    const barcode = normalizeBarcodeInput(input.barcode || input.sku);
    const cost = roundMoney(input.cost_price || '0', 4);
    const sale = roundMoney(input.sale_price || '0', 2);
    const taxRate = roundMoney(input.tax_rate ?? '5.00', 2);
    const company = this.getCompany(companyId)!;
    const currencyCode = input.currency_code || company.base_currency;
    const whId =
      input.warehouse_id ||
      ((this.db.prepare('SELECT id FROM warehouses WHERE company_id = ? ORDER BY is_default DESC LIMIT 1').get(companyId) as { id: string }).id);

    if (!sku || !input.name_ar.trim()) {
      throw new Error('SKU and product name are required');
    }

    this.db
      .prepare(
        `INSERT INTO products (
          id, company_id, sku, barcode, name_ar, name_en, category, uom_ar, uom_en,
          cost_price, sale_price, tax_rate, currency_code, min_stock, is_active, is_demo, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        id,
        companyId,
        sku,
        barcode,
        input.name_ar.trim(),
        (input.name_en || input.name_ar).trim(),
        input.category || 'عام / General',
        input.uom_ar || 'حبة',
        input.uom_en || 'Piece',
        roundMoney(cost, 2),
        sale,
        taxRate,
        currencyCode,
        roundQty(input.min_stock || '5'),
        input.is_demo ? 1 : 0,
        now
      );

    const openQty = d(input.opening_qty || '0');
    const rate = this.getCurrencyRate(companyId, currencyCode);
    const unitCostBase = d(cost).mul(d(rate)).toFixed(4);

    this.db
      .prepare(
        `INSERT INTO inventory_balances (company_id, warehouse_id, product_id, qty_on_hand, avg_cost_base, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(companyId, whId, id, roundQty(openQty), unitCostBase, now);

    if (openQty.gt(0)) {
      const totalCostBase = openQty.mul(d(unitCostBase)).toFixed(2);
      this.db
        .prepare(
          `INSERT INTO stock_movements (id, company_id, warehouse_id, product_id, movement_type, qty_delta, unit_cost_base, total_cost_base, reference_no, created_at)
           VALUES (?, ?, ?, ?, 'OPENING', ?, ?, ?, ?, ?)`
        )
        .run(newId(), companyId, whId, id, roundQty(openQty), unitCostBase, totalCostBase, `OPEN-${sku}`, now);

      if (d(totalCostBase).gt(0)) {
        const invAcc = this.getAccountByRole(companyId, 'INVENTORY');
        const capAcc = this.getAccountByRole(companyId, 'CAPITAL');
        this.postBalancedJournalInternal({
          companyId,
          sourceType: 'OPENING_STOCK',
          sourceId: id,
          description: `رصيد مخزون افتتاحي: ${input.name_ar} (${roundQty(openQty)})`,
          createdBy: actorEmail,
          lines: [
            { accountId: invAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: totalCostBase, creditTx: '0.00', debitBase: totalCostBase, creditBase: '0.00', memo: sku },
            { accountId: capAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: '0.00', creditTx: totalCostBase, debitBase: '0.00', creditBase: totalCostBase, memo: sku },
          ],
        });
      }
    }

    this.appendAudit(companyId, actorEmail, 'CREATE_PRODUCT', 'PRODUCT', id, `Created product ${sku} (${input.name_ar})`);
    return this.listProducts(companyId, whId).find((p) => p.id === id)!;
  }

  adjustOrTransferStock(
    companyId: string,
    actorEmail: string,
    input: {
      mode: 'ADJUSTMENT' | 'TRANSFER';
      product_id: string;
      warehouse_id: string;
      target_warehouse_id?: string;
      qty_delta: string; // positive or negative for adjustment; positive for transfer
      reason?: string;
    }
  ): { ok: true } {
    return this.withTx(() => {
      const company = this.getCompany(companyId)!;
      const now = new Date().toISOString();
      const prod = this.db
        .prepare('SELECT * FROM products WHERE company_id = ? AND id = ?')
        .get(companyId, input.product_id) as { id: string; sku: string; name_ar: string; cost_price: string } | undefined;
      if (!prod) throw new Error('Product not found');

      const bal = this.db
        .prepare('SELECT * FROM inventory_balances WHERE company_id = ? AND warehouse_id = ? AND product_id = ?')
        .get(companyId, input.warehouse_id, input.product_id) as { qty_on_hand: string; avg_cost_base: string } | undefined;
      const curQty = d(bal?.qty_on_hand ?? '0');
      const avgCost = d(bal?.avg_cost_base ?? prod.cost_price);
      const delta = d(input.qty_delta);

      if (delta.eq(0)) throw new Error('Quantity delta cannot be zero');

      if (input.mode === 'TRANSFER') {
        if (!input.target_warehouse_id || input.target_warehouse_id === input.warehouse_id) {
          throw new Error('Target warehouse must differ from source warehouse');
        }
        if (delta.lte(0)) throw new Error('Transfer quantity must be positive');
        if (curQty.lt(delta)) throw new Error('Insufficient stock in source warehouse for transfer');

        const newSrcQty = curQty.sub(delta);
        this.upsertBalance(companyId, input.warehouse_id, input.product_id, roundQty(newSrcQty), avgCost.toFixed(4), now);

        const destBal = this.db
          .prepare('SELECT * FROM inventory_balances WHERE company_id = ? AND warehouse_id = ? AND product_id = ?')
          .get(companyId, input.target_warehouse_id, input.product_id) as { qty_on_hand: string; avg_cost_base: string } | undefined;
        const wacDest = calculateWeightedAverageCost({
          oldQty: destBal?.qty_on_hand ?? '0',
          oldAvgCostBase: destBal?.avg_cost_base ?? avgCost.toFixed(4),
          addedQty: roundQty(delta),
          addedUnitCostBase: avgCost.toFixed(4),
        });
        this.upsertBalance(companyId, input.target_warehouse_id, input.product_id, wacDest.newQty, wacDest.newAvgCostBase, now);

        const totalVal = delta.mul(avgCost).toFixed(2);
        const ref = `TRF-${Date.now().toString().slice(-6)}`;
        this.db
          .prepare(
            `INSERT INTO stock_movements (id, company_id, warehouse_id, product_id, movement_type, qty_delta, unit_cost_base, total_cost_base, reference_no, created_at)
             VALUES (?, ?, ?, ?, 'TRANSFER_OUT', ?, ?, ?, ?, ?)`
          )
          .run(newId(), companyId, input.warehouse_id, input.product_id, roundQty(delta.neg()), avgCost.toFixed(4), totalVal, ref, now);
        this.db
          .prepare(
            `INSERT INTO stock_movements (id, company_id, warehouse_id, product_id, movement_type, qty_delta, unit_cost_base, total_cost_base, reference_no, created_at)
             VALUES (?, ?, ?, ?, 'TRANSFER_IN', ?, ?, ?, ?, ?)`
          )
          .run(newId(), companyId, input.target_warehouse_id, input.product_id, roundQty(delta), avgCost.toFixed(4), totalVal, ref, now);

        this.appendAudit(companyId, actorEmail, 'STOCK_TRANSFER', 'PRODUCT', input.product_id, `Transferred ${roundQty(delta)} of ${prod.sku}`);
        return { ok: true };
      }

      // ADJUSTMENT
      const newQty = curQty.add(delta);
      this.upsertBalance(companyId, input.warehouse_id, input.product_id, roundQty(newQty), avgCost.toFixed(4), now);
      const totalVal = delta.abs().mul(avgCost).toFixed(2);
      const ref = `ADJ-${Date.now().toString().slice(-6)}`;

      this.db
        .prepare(
          `INSERT INTO stock_movements (id, company_id, warehouse_id, product_id, movement_type, qty_delta, unit_cost_base, total_cost_base, reference_no, created_at)
           VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, ?, ?, ?, ?)`
        )
        .run(newId(), companyId, input.warehouse_id, input.product_id, roundQty(delta), avgCost.toFixed(4), totalVal, ref, now);

      if (d(totalVal).gt(0)) {
        const invAcc = this.getAccountByRole(companyId, 'INVENTORY');
        const adjAcc = this.getAccountByRole(companyId, 'INV_ADJUST');
        const isGain = delta.gt(0);
        this.postBalancedJournalInternal({
          companyId,
          sourceType: 'STOCK_ADJUSTMENT',
          sourceId: input.product_id,
          description: `تسوية مخزون (${prod.name_ar}): ${input.reason || ref}`,
          createdBy: actorEmail,
          lines: [
            {
              accountId: isGain ? invAcc.id : adjAcc.id,
              currencyCode: company.base_currency,
              exchangeRate: '1.0000',
              debitTx: totalVal,
              creditTx: '0.00',
              debitBase: totalVal,
              creditBase: '0.00',
              memo: ref,
            },
            {
              accountId: isGain ? adjAcc.id : invAcc.id,
              currencyCode: company.base_currency,
              exchangeRate: '1.0000',
              debitTx: '0.00',
              creditTx: totalVal,
              debitBase: '0.00',
              creditBase: totalVal,
              memo: ref,
            },
          ],
        });
      }

      this.appendAudit(companyId, actorEmail, 'STOCK_ADJUSTMENT', 'PRODUCT', input.product_id, `Adjusted ${prod.sku} by ${roundQty(delta)}`);
      return { ok: true };
    });
  }

  private upsertBalance(companyId: string, warehouseId: string, productId: string, qty: string, avgCost: string, now: string): void {
    this.db
      .prepare(
        `INSERT INTO inventory_balances (company_id, warehouse_id, product_id, qty_on_hand, avg_cost_base, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (company_id, warehouse_id, product_id)
         DO UPDATE SET qty_on_hand = excluded.qty_on_hand, avg_cost_base = excluded.avg_cost_base, updated_at = excluded.updated_at`
      )
      .run(companyId, warehouseId, productId, qty, avgCost, now);
  }

  listParties(companyId: string): Party[] {
    const rows = this.db
      .prepare('SELECT * FROM parties WHERE company_id = ? ORDER BY created_at DESC')
      .all(companyId) as Array<Omit<Party, 'is_demo'> & { is_demo: number }>;
    return rows.map((r) => ({ ...r, is_demo: Boolean(r.is_demo) }));
  }

  createParty(companyId: string, actorEmail: string, input: Parameters<ErpService['createPartyInternal']>[2]): Party {
    return this.withTx(() => this.createPartyInternal(companyId, actorEmail, input));
  }

  private createPartyInternal(
    companyId: string,
    actorEmail: string,
    input: {
      party_type: 'CUSTOMER' | 'SUPPLIER';
      code?: string;
      name_ar: string;
      name_en?: string;
      phone?: string;
      email?: string;
      tax_number?: string;
      credit_limit?: string;
      is_demo?: boolean;
    }
  ): Party {
    if (!input.name_ar.trim()) throw new Error('Party name is required');
    const id = newId();
    const now = new Date().toISOString();
    const cnt = (this.db.prepare('SELECT COUNT(*) AS cnt FROM parties WHERE company_id = ? AND party_type = ?').get(companyId, input.party_type) as { cnt: number }).cnt + 1;
    const code = input.code?.trim() || `${input.party_type === 'CUSTOMER' ? 'CUST' : 'SUP'}-${String(cnt).padStart(3, '0')}`;

    this.db
      .prepare(
        `INSERT INTO parties (id, company_id, party_type, code, name_ar, name_en, phone, email, tax_number, credit_limit, balance_base, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '0.00', ?, ?)`
      )
      .run(
        id,
        companyId,
        input.party_type,
        code,
        input.name_ar.trim(),
        (input.name_en || input.name_ar).trim(),
        input.phone ?? '',
        input.email ?? '',
        input.tax_number ?? '',
        roundMoney(input.credit_limit ?? '0'),
        input.is_demo ? 1 : 0,
        now
      );

    this.appendAudit(companyId, actorEmail, `CREATE_${input.party_type}`, 'PARTY', id, `Created ${input.party_type} ${code} (${input.name_ar})`);
    return this.listParties(companyId).find((p) => p.id === id)!;
  }

  getCurrencyRate(companyId: string, code: string): string {
    const row = this.db
      .prepare('SELECT rate_to_base FROM currencies WHERE company_id = ? AND code = ?')
      .get(companyId, code) as { rate_to_base: string } | undefined;
    return row?.rate_to_base ?? '1.0000';
  }

  updateCurrencyRate(companyId: string, actorEmail: string, code: string, rateToBase: string): CurrencyRate {
    return this.withTx(() => {
      if (d(rateToBase).lte(0)) throw new Error('Exchange rate must be positive');
      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE currencies SET rate_to_base = ?, updated_at = ? WHERE company_id = ? AND code = ?')
        .run(roundQty(rateToBase), now, companyId, code);
      this.appendAudit(companyId, actorEmail, 'UPDATE_FX_RATE', 'CURRENCY', code, `Updated ${code} rate to ${rateToBase}`);
      return this.db.prepare('SELECT * FROM currencies WHERE company_id = ? AND code = ?').get(companyId, code) as unknown as CurrencyRate;
    });
  }

  createSale(companyId: string, actorEmail: string, input: Parameters<ErpService['createSaleInternal']>[2]): SalesInvoice {
    return this.withTx(() => this.createSaleInternal(companyId, actorEmail, input));
  }

  private createSaleInternal(
    companyId: string,
    actorEmail: string,
    input: {
      branch_id?: string;
      warehouse_id?: string;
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
    }
  ): SalesInvoice {
    // Idempotency check
    const existingIdem = this.db
      .prepare('SELECT resource_id FROM sync_idempotency_keys WHERE company_id = ? AND idempotency_key = ?')
      .get(companyId, input.idempotency_key) as { resource_id: string } | undefined;
    if (existingIdem) {
      return this.listSales(companyId).find((s) => s.id === existingIdem.resource_id)!;
    }

    if (!input.lines || input.lines.length === 0) throw new Error('Invoice must contain at least one line');
    const company = this.getCompany(companyId)!;
    const branchId =
      input.branch_id || (this.db.prepare('SELECT id FROM branches WHERE company_id = ? LIMIT 1').get(companyId) as { id: string }).id;
    const warehouseId =
      input.warehouse_id ||
      (this.db.prepare('SELECT id FROM warehouses WHERE company_id = ? ORDER BY is_default DESC LIMIT 1').get(companyId) as { id: string }).id;
    const currencyCode = input.currency_code || company.base_currency;
    const fxRate = input.exchange_rate || this.getCurrencyRate(companyId, currencyCode);
    const now = new Date().toISOString();

    let subtotalTx = d(0);
    let discountTx = d(0);
    let taxTx = d(0);
    let totalTx = d(0);
    let totalCogsBase = d(0);

    const preparedLines: Array<{
      productId: string;
      sku: string;
      nameAr: string;
      qty: string;
      unitPriceTx: string;
      discountTx: string;
      taxRate: string;
      taxTx: string;
      lineTotalTx: string;
      cogsBase: string;
      newQty: string;
      avgCostBase: string;
    }> = [];

    for (const rawLine of input.lines) {
      const prod = this.db
        .prepare('SELECT * FROM products WHERE company_id = ? AND id = ?')
        .get(companyId, rawLine.product_id) as { id: string; sku: string; name_ar: string; tax_rate: string; cost_price: string } | undefined;
      if (!prod) throw new Error(`Product ${rawLine.product_id} not found`);

      const bal = this.db
        .prepare('SELECT * FROM inventory_balances WHERE company_id = ? AND warehouse_id = ? AND product_id = ?')
        .get(companyId, warehouseId, prod.id) as { qty_on_hand: string; avg_cost_base: string } | undefined;
      const curQty = d(bal?.qty_on_hand ?? '0');
      const avgCost = d(bal?.avg_cost_base ?? prod.cost_price);

      const calc = calculateLineTotals({
        qty: rawLine.qty,
        unitPrice: rawLine.unit_price,
        discountAmount: rawLine.discount_amount ?? '0',
        taxRatePercent: rawLine.tax_rate ?? prod.tax_rate ?? company.default_tax_rate,
        taxMode: company.price_tax_mode,
      });

      const qtyDec = d(calc.qty);
      const lineCogs = qtyDec.mul(avgCost).toDecimalPlaces(2);

      // Update physical balance (ALLOW_WITH_ALERT for offline POS resilience, or normal deduction)
      const newQty = input.doc_type === 'SALE' ? curQty.sub(qtyDec) : curQty.add(qtyDec);

      subtotalTx = subtotalTx.add(d(calc.net_tx));
      discountTx = discountTx.add(d(calc.discount_tx));
      taxTx = taxTx.add(d(calc.tax_tx));
      totalTx = totalTx.add(d(calc.gross_tx));
      totalCogsBase = totalCogsBase.add(lineCogs);

      preparedLines.push({
        productId: prod.id,
        sku: prod.sku,
        nameAr: prod.name_ar,
        qty: calc.qty,
        unitPriceTx: calc.unit_price_tx,
        discountTx: calc.discount_tx,
        taxRate: rawLine.tax_rate ?? prod.tax_rate ?? company.default_tax_rate,
        taxTx: calc.tax_tx,
        lineTotalTx: calc.gross_tx,
        cogsBase: lineCogs.toFixed(2),
        newQty: roundQty(newQty),
        avgCostBase: avgCost.toFixed(4),
      });
    }

    const totalBase = totalTx.mul(d(fxRate)).toDecimalPlaces(2);
    const netBase = subtotalTx.mul(d(fxRate)).toDecimalPlaces(2);
    const taxBase = totalBase.sub(netBase); // avoids rounding mismatch between net+tax and gross

    const requestedPaid = input.payment_method === 'CREDIT' ? d(input.paid_tx ?? '0') : d(input.paid_tx ?? totalTx);
    const paidTx = requestedPaid.gt(totalTx) ? totalTx : requestedPaid;
    const unpaidTx = totalTx.sub(paidTx);

    if (unpaidTx.gt(0) && !input.customer_id) {
      throw new Error('Customer selection is required for credit / unpaid invoices');
    }

    const paidBase = paidTx.mul(d(fxRate)).toDecimalPlaces(2);
    const unpaidBase = totalBase.sub(paidBase);

    if (input.customer_id && unpaidBase.gt(0) && input.doc_type === 'SALE') {
      const cust = this.db
        .prepare('SELECT credit_limit, balance_base FROM parties WHERE company_id = ? AND id = ? AND party_type = ?')
        .get(companyId, input.customer_id, 'CUSTOMER') as { credit_limit: string; balance_base: string } | undefined;
      if (!cust) throw new Error('Customer not found');
      const limit = d(cust.credit_limit);
      if (limit.gt(0) && d(cust.balance_base).add(unpaidBase).gt(limit) && !input.offline_ref) {
        throw new Error(`Customer credit limit (${limit.toFixed(2)}) exceeded`);
      }
    }

    const invoiceId = newId();
    const invoiceNo = this.nextDocNumber(companyId, 'sales_invoices', 'invoice_no', input.doc_type === 'SALE' ? 'INV' : 'SRN');

    const cashAcc = this.getAccountByRole(companyId, input.payment_method === 'BANK' || input.payment_method === 'CARD' ? 'BANK' : 'CASH');
    const arAcc = this.getAccountByRole(companyId, 'AR');
    const revAcc = this.getAccountByRole(companyId, input.doc_type === 'SALE' ? 'SALES_REV' : 'SALES_RETURNS');
    const outVatAcc = this.getAccountByRole(companyId, 'OUTPUT_VAT');
    const cogsAcc = this.getAccountByRole(companyId, 'COGS');
    const invAcc = this.getAccountByRole(companyId, 'INVENTORY');

    const journalLines: Parameters<ErpService['postBalancedJournalInternal']>[0]['lines'] = [];
    if (input.doc_type === 'SALE') {
      if (paidBase.gt(0)) {
        journalLines.push({ accountId: cashAcc.id, currencyCode, exchangeRate: fxRate, debitTx: paidTx.toFixed(2), creditTx: '0.00', debitBase: paidBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      }
      if (unpaidBase.gt(0)) {
        journalLines.push({ accountId: arAcc.id, partyType: 'CUSTOMER', partyId: input.customer_id!, currencyCode, exchangeRate: fxRate, debitTx: unpaidTx.toFixed(2), creditTx: '0.00', debitBase: unpaidBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      }
      journalLines.push({ accountId: revAcc.id, currencyCode, exchangeRate: fxRate, debitTx: '0.00', creditTx: subtotalTx.toFixed(2), debitBase: '0.00', creditBase: netBase.toFixed(2), memo: invoiceNo });
      if (taxBase.gt(0)) {
        journalLines.push({ accountId: outVatAcc.id, currencyCode, exchangeRate: fxRate, debitTx: '0.00', creditTx: taxTx.toFixed(2), debitBase: '0.00', creditBase: taxBase.toFixed(2), memo: invoiceNo });
      }
      if (totalCogsBase.gt(0)) {
        journalLines.push({ accountId: cogsAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: totalCogsBase.toFixed(2), creditTx: '0.00', debitBase: totalCogsBase.toFixed(2), creditBase: '0.00', memo: `${invoiceNo} COGS` });
        journalLines.push({ accountId: invAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: '0.00', creditTx: totalCogsBase.toFixed(2), debitBase: '0.00', creditBase: totalCogsBase.toFixed(2), memo: `${invoiceNo} Inventory` });
      }
    } else {
      // SALE RETURN
      journalLines.push({ accountId: revAcc.id, currencyCode, exchangeRate: fxRate, debitTx: subtotalTx.toFixed(2), creditTx: '0.00', debitBase: netBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      if (taxBase.gt(0)) {
        journalLines.push({ accountId: outVatAcc.id, currencyCode, exchangeRate: fxRate, debitTx: taxTx.toFixed(2), creditTx: '0.00', debitBase: taxBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      }
      if (paidBase.gt(0)) {
        journalLines.push({ accountId: cashAcc.id, currencyCode, exchangeRate: fxRate, debitTx: '0.00', creditTx: paidTx.toFixed(2), debitBase: '0.00', creditBase: paidBase.toFixed(2), memo: invoiceNo });
      }
      if (unpaidBase.gt(0)) {
        journalLines.push({ accountId: arAcc.id, partyType: 'CUSTOMER', partyId: input.customer_id!, currencyCode, exchangeRate: fxRate, debitTx: '0.00', creditTx: unpaidTx.toFixed(2), debitBase: '0.00', creditBase: unpaidBase.toFixed(2), memo: invoiceNo });
      }
      if (totalCogsBase.gt(0)) {
        journalLines.push({ accountId: invAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: totalCogsBase.toFixed(2), creditTx: '0.00', debitBase: totalCogsBase.toFixed(2), creditBase: '0.00', memo: `${invoiceNo} Return Stock` });
        journalLines.push({ accountId: cogsAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: '0.00', creditTx: totalCogsBase.toFixed(2), debitBase: '0.00', creditBase: totalCogsBase.toFixed(2), memo: `${invoiceNo} Return COGS` });
      }
    }

    const je = this.postBalancedJournalInternal({
      companyId,
      sourceType: input.doc_type === 'SALE' ? 'SALES_INVOICE' : 'SALES_RETURN',
      sourceId: invoiceId,
      description: `${input.doc_type === 'SALE' ? 'فاتورة مبيعات / Sales Invoice' : 'مرتجع مبيعات / Sales Return'} ${invoiceNo}`,
      createdBy: actorEmail,
      lines: journalLines,
    });

    this.db
      .prepare(
        `INSERT INTO sales_invoices (
          id, company_id, branch_id, warehouse_id, invoice_no, doc_type, original_invoice_id,
          customer_id, currency_code, exchange_rate, price_tax_mode, subtotal_tx, discount_tx, tax_tx,
          total_tx, total_base, paid_tx, payment_method, status, journal_entry_id, offline_ref, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, ?)`
      )
      .run(
        invoiceId,
        companyId,
        branchId,
        warehouseId,
        invoiceNo,
        input.doc_type,
        input.original_invoice_id ?? null,
        input.customer_id ?? null,
        currencyCode,
        fxRate,
        company.price_tax_mode,
        subtotalTx.toFixed(2),
        discountTx.toFixed(2),
        taxTx.toFixed(2),
        totalTx.toFixed(2),
        totalBase.toFixed(2),
        paidTx.toFixed(2),
        input.payment_method,
        je.id,
        input.offline_ref ?? null,
        input.idempotency_key,
        now
      );

    for (const line of preparedLines) {
      this.db
        .prepare(
          `INSERT INTO sales_invoice_lines (id, company_id, invoice_id, product_id, qty, unit_price_tx, discount_tx, tax_rate, tax_tx, line_total_tx, cogs_base)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId(),
          companyId,
          invoiceId,
          line.productId,
          line.qty,
          line.unitPriceTx,
          line.discountTx,
          line.taxRate,
          line.taxTx,
          line.lineTotalTx,
          line.cogsBase
        );

      this.upsertBalance(companyId, warehouseId, line.productId, line.newQty, line.avgCostBase, now);
      const signedQty = input.doc_type === 'SALE' ? d(line.qty).neg() : d(line.qty);
      this.db
        .prepare(
          `INSERT INTO stock_movements (id, company_id, warehouse_id, product_id, movement_type, qty_delta, unit_cost_base, total_cost_base, reference_no, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId(),
          companyId,
          warehouseId,
          line.productId,
          input.doc_type === 'SALE' ? 'SALE' : 'SALE_RETURN',
          roundQty(signedQty),
          line.avgCostBase,
          line.cogsBase,
          invoiceNo,
          now
        );
    }

    if (input.customer_id && unpaidBase.gt(0)) {
      const deltaAr = input.doc_type === 'SALE' ? unpaidBase : unpaidBase.neg();
      const cust = this.db.prepare('SELECT balance_base FROM parties WHERE id = ?').get(input.customer_id) as { balance_base: string };
      this.db
        .prepare('UPDATE parties SET balance_base = ? WHERE id = ?')
        .run(d(cust.balance_base).add(deltaAr).toFixed(2), input.customer_id);
    }

    this.db
      .prepare(
        `INSERT INTO sync_idempotency_keys (company_id, idempotency_key, operation, resource_id, response_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(companyId, input.idempotency_key, input.doc_type, invoiceId, JSON.stringify({ invoiceId, invoiceNo }), now);

    this.appendAudit(companyId, actorEmail, `POST_${input.doc_type}`, 'SALES_INVOICE', invoiceId, `Posted ${invoiceNo} (${totalTx.toFixed(2)} ${currencyCode})`);
    return this.listSales(companyId).find((s) => s.id === invoiceId)!;
  }

  createPurchase(companyId: string, actorEmail: string, input: Parameters<ErpService['createPurchaseInternal']>[2]): PurchaseInvoice {
    return this.withTx(() => this.createPurchaseInternal(companyId, actorEmail, input));
  }

  private createPurchaseInternal(
    companyId: string,
    actorEmail: string,
    input: {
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
    }
  ): PurchaseInvoice {
    const existingIdem = this.db
      .prepare('SELECT resource_id FROM sync_idempotency_keys WHERE company_id = ? AND idempotency_key = ?')
      .get(companyId, input.idempotency_key) as { resource_id: string } | undefined;
    if (existingIdem) {
      return this.listPurchases(companyId).find((p) => p.id === existingIdem.resource_id)!;
    }

    if (!input.lines || input.lines.length === 0) throw new Error('Purchase invoice must contain at least one line');
    const company = this.getCompany(companyId)!;
    const branchId = input.branch_id || (this.db.prepare('SELECT id FROM branches WHERE company_id = ? LIMIT 1').get(companyId) as { id: string }).id;
    const warehouseId =
      input.warehouse_id ||
      (this.db.prepare('SELECT id FROM warehouses WHERE company_id = ? ORDER BY is_default DESC LIMIT 1').get(companyId) as { id: string }).id;
    const currencyCode = input.currency_code || company.base_currency;
    const fxRate = input.exchange_rate || this.getCurrencyRate(companyId, currencyCode);
    const now = new Date().toISOString();

    let subtotalTx = d(0);
    let taxTx = d(0);
    let totalTx = d(0);
    let inventoryAssetDeltaBase = d(0);
    let supplierCreditNetBase = d(0);

    const preparedLines: Array<{
      productId: string;
      qty: string;
      unitCostTx: string;
      taxRate: string;
      taxTx: string;
      lineTotalTx: string;
      newQty: string;
      newAvgCostBase: string;
      movementCostTotalBase: string;
    }> = [];

    for (const rawLine of input.lines) {
      const prod = this.db
        .prepare('SELECT * FROM products WHERE company_id = ? AND id = ?')
        .get(companyId, rawLine.product_id) as { id: string; sku: string; tax_rate: string; cost_price: string } | undefined;
      if (!prod) throw new Error(`Product ${rawLine.product_id} not found`);

      const bal = this.db
        .prepare('SELECT * FROM inventory_balances WHERE company_id = ? AND warehouse_id = ? AND product_id = ?')
        .get(companyId, warehouseId, prod.id) as { qty_on_hand: string; avg_cost_base: string } | undefined;
      const curQty = d(bal?.qty_on_hand ?? '0');
      const curAvg = d(bal?.avg_cost_base ?? prod.cost_price);

      const calc = calculateLineTotals({
        qty: rawLine.qty,
        unitPrice: rawLine.unit_price,
        discountAmount: '0',
        taxRatePercent: rawLine.tax_rate ?? prod.tax_rate ?? company.default_tax_rate,
        taxMode: 'EXCLUSIVE',
      });

      const qtyDec = d(calc.qty);
      const netLineBase = d(calc.net_tx).mul(d(fxRate)).toDecimalPlaces(2);
      const unitCostBase = netLineBase.div(qtyDec).toDecimalPlaces(4);

      subtotalTx = subtotalTx.add(d(calc.net_tx));
      taxTx = taxTx.add(d(calc.tax_tx));
      totalTx = totalTx.add(d(calc.gross_tx));

      if (input.doc_type === 'PURCHASE') {
        const wac = calculateWeightedAverageCost({
          oldQty: curQty.toFixed(4),
          oldAvgCostBase: curAvg.toFixed(4),
          addedQty: calc.qty,
          addedUnitCostBase: unitCostBase.toFixed(4),
        });
        inventoryAssetDeltaBase = inventoryAssetDeltaBase.add(netLineBase);
        supplierCreditNetBase = supplierCreditNetBase.add(netLineBase);
        preparedLines.push({
          productId: prod.id,
          qty: calc.qty,
          unitCostTx: calc.unit_price_tx,
          taxRate: rawLine.tax_rate ?? prod.tax_rate ?? company.default_tax_rate,
          taxTx: calc.tax_tx,
          lineTotalTx: calc.gross_tx,
          newQty: wac.newQty,
          newAvgCostBase: wac.newAvgCostBase,
          movementCostTotalBase: netLineBase.toFixed(2),
        });
      } else {
        // PURCHASE RETURN: leave inventory at current WAC; capture cost variance vs supplier credit!
        const invRemovedBase = qtyDec.mul(curAvg).toDecimalPlaces(2);
        inventoryAssetDeltaBase = inventoryAssetDeltaBase.add(invRemovedBase);
        supplierCreditNetBase = supplierCreditNetBase.add(netLineBase);
        preparedLines.push({
          productId: prod.id,
          qty: calc.qty,
          unitCostTx: calc.unit_price_tx,
          taxRate: rawLine.tax_rate ?? prod.tax_rate ?? company.default_tax_rate,
          taxTx: calc.tax_tx,
          lineTotalTx: calc.gross_tx,
          newQty: roundQty(curQty.sub(qtyDec)),
          newAvgCostBase: curAvg.toFixed(4),
          movementCostTotalBase: invRemovedBase.toFixed(2),
        });
      }
    }

    const totalBase = totalTx.mul(d(fxRate)).toDecimalPlaces(2);
    const taxBase = totalBase.sub(supplierCreditNetBase);
    const paidTx = input.payment_method === 'CREDIT' ? d(input.paid_tx ?? '0') : totalTx;
    const unpaidTx = totalTx.sub(paidTx);
    const paidBase = paidTx.mul(d(fxRate)).toDecimalPlaces(2);
    const unpaidBase = totalBase.sub(paidBase);

    const invoiceId = newId();
    const invoiceNo = this.nextDocNumber(companyId, 'purchase_invoices', 'invoice_no', input.doc_type === 'PURCHASE' ? 'PUR' : 'PRN');

    const invAcc = this.getAccountByRole(companyId, 'INVENTORY');
    const inVatAcc = this.getAccountByRole(companyId, 'INPUT_VAT');
    const apAcc = this.getAccountByRole(companyId, 'AP');
    const cashAcc = this.getAccountByRole(companyId, input.payment_method === 'BANK' ? 'BANK' : 'CASH');
    const varAcc = this.getAccountByRole(companyId, 'COST_VARIANCE');

    const journalLines: Parameters<ErpService['postBalancedJournalInternal']>[0]['lines'] = [];
    if (input.doc_type === 'PURCHASE') {
      journalLines.push({ accountId: invAcc.id, currencyCode, exchangeRate: fxRate, debitTx: subtotalTx.toFixed(2), creditTx: '0.00', debitBase: inventoryAssetDeltaBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      if (taxBase.gt(0)) {
        journalLines.push({ accountId: inVatAcc.id, currencyCode, exchangeRate: fxRate, debitTx: taxTx.toFixed(2), creditTx: '0.00', debitBase: taxBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      }
      if (paidBase.gt(0)) {
        journalLines.push({ accountId: cashAcc.id, currencyCode, exchangeRate: fxRate, debitTx: '0.00', creditTx: paidTx.toFixed(2), debitBase: '0.00', creditBase: paidBase.toFixed(2), memo: invoiceNo });
      }
      if (unpaidBase.gt(0)) {
        journalLines.push({ accountId: apAcc.id, partyType: 'SUPPLIER', partyId: input.supplier_id, currencyCode, exchangeRate: fxRate, debitTx: '0.00', creditTx: unpaidTx.toFixed(2), debitBase: '0.00', creditBase: unpaidBase.toFixed(2), memo: invoiceNo });
      }
    } else {
      // PURCHASE RETURN (Supports both positive and negative cost variance)
      if (paidBase.gt(0)) {
        journalLines.push({ accountId: cashAcc.id, currencyCode, exchangeRate: fxRate, debitTx: paidTx.toFixed(2), creditTx: '0.00', debitBase: paidBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      }
      if (unpaidBase.gt(0)) {
        journalLines.push({ accountId: apAcc.id, partyType: 'SUPPLIER', partyId: input.supplier_id, currencyCode, exchangeRate: fxRate, debitTx: unpaidTx.toFixed(2), creditTx: '0.00', debitBase: unpaidBase.toFixed(2), creditBase: '0.00', memo: invoiceNo });
      }
      journalLines.push({ accountId: invAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: '0.00', creditTx: inventoryAssetDeltaBase.toFixed(2), debitBase: '0.00', creditBase: inventoryAssetDeltaBase.toFixed(2), memo: invoiceNo });
      if (taxBase.gt(0)) {
        journalLines.push({ accountId: inVatAcc.id, currencyCode, exchangeRate: fxRate, debitTx: '0.00', creditTx: taxTx.toFixed(2), debitBase: '0.00', creditBase: taxBase.toFixed(2), memo: invoiceNo });
      }
      const variance = inventoryAssetDeltaBase.sub(supplierCreditNetBase);
      if (variance.gt(0)) {
        // Unfavorable variance (inventory removed > supplier credit)
        journalLines.push({ accountId: varAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: variance.toFixed(2), creditTx: '0.00', debitBase: variance.toFixed(2), creditBase: '0.00', memo: `${invoiceNo} Cost Variance` });
      } else if (variance.lt(0)) {
        // Favorable variance (supplier credit > inventory removed)
        journalLines.push({ accountId: varAcc.id, currencyCode: company.base_currency, exchangeRate: '1.0000', debitTx: '0.00', creditTx: variance.abs().toFixed(2), debitBase: '0.00', creditBase: variance.abs().toFixed(2), memo: `${invoiceNo} Cost Variance` });
      }
    }

    const je = this.postBalancedJournalInternal({
      companyId,
      sourceType: input.doc_type === 'PURCHASE' ? 'PURCHASE_INVOICE' : 'PURCHASE_RETURN',
      sourceId: invoiceId,
      description: `${input.doc_type === 'PURCHASE' ? 'فاتورة مشتريات / Purchase Invoice' : 'مرتجع مشتريات / Purchase Return'} ${invoiceNo}`,
      createdBy: actorEmail,
      lines: journalLines,
    });

    this.db
      .prepare(
        `INSERT INTO purchase_invoices (
          id, company_id, branch_id, warehouse_id, invoice_no, doc_type, original_invoice_id,
          supplier_id, currency_code, exchange_rate, subtotal_tx, tax_tx, total_tx, total_base,
          paid_tx, payment_method, journal_entry_id, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invoiceId,
        companyId,
        branchId,
        warehouseId,
        invoiceNo,
        input.doc_type,
        input.original_invoice_id ?? null,
        input.supplier_id,
        currencyCode,
        fxRate,
        subtotalTx.toFixed(2),
        taxTx.toFixed(2),
        totalTx.toFixed(2),
        totalBase.toFixed(2),
        paidTx.toFixed(2),
        input.payment_method,
        je.id,
        input.idempotency_key,
        now
      );

    for (const line of preparedLines) {
      this.db
        .prepare(
          `INSERT INTO purchase_invoice_lines (id, company_id, invoice_id, product_id, qty, unit_cost_tx, tax_rate, tax_tx, line_total_tx)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(newId(), companyId, invoiceId, line.productId, line.qty, line.unitCostTx, line.taxRate, line.taxTx, line.lineTotalTx);

      this.upsertBalance(companyId, warehouseId, line.productId, line.newQty, line.newAvgCostBase, now);
      if (input.doc_type === 'PURCHASE') {
        this.db.prepare('UPDATE products SET cost_price = ? WHERE id = ?').run(roundMoney(line.newAvgCostBase, 2), line.productId);
      }

      const signedQty = input.doc_type === 'PURCHASE' ? d(line.qty) : d(line.qty).neg();
      this.db
        .prepare(
          `INSERT INTO stock_movements (id, company_id, warehouse_id, product_id, movement_type, qty_delta, unit_cost_base, total_cost_base, reference_no, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId(),
          companyId,
          warehouseId,
          line.productId,
          input.doc_type === 'PURCHASE' ? 'PURCHASE' : 'PURCHASE_RETURN',
          roundQty(signedQty),
          line.newAvgCostBase,
          line.movementCostTotalBase,
          invoiceNo,
          now
        );
    }

    if (unpaidBase.gt(0)) {
      const deltaAp = input.doc_type === 'PURCHASE' ? unpaidBase : unpaidBase.neg();
      const sup = this.db.prepare('SELECT balance_base FROM parties WHERE id = ?').get(input.supplier_id) as { balance_base: string };
      this.db
        .prepare('UPDATE parties SET balance_base = ? WHERE id = ?')
        .run(d(sup.balance_base).add(deltaAp).toFixed(2), input.supplier_id);
    }

    this.db
      .prepare(
        `INSERT INTO sync_idempotency_keys (company_id, idempotency_key, operation, resource_id, response_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(companyId, input.idempotency_key, input.doc_type, invoiceId, JSON.stringify({ invoiceId, invoiceNo }), now);

    this.appendAudit(companyId, actorEmail, `POST_${input.doc_type}`, 'PURCHASE_INVOICE', invoiceId, `Posted ${invoiceNo} (${totalTx.toFixed(2)} ${currencyCode})`);
    return this.listPurchases(companyId).find((p) => p.id === invoiceId)!;
  }

  recordPartyPayment(
    companyId: string,
    actorEmail: string,
    input: {
      party_type: 'CUSTOMER' | 'SUPPLIER';
      party_id: string;
      method: 'CASH' | 'BANK' | 'CARD';
      currency_code: string;
      settlement_rate?: string;
      historical_rate?: string;
      amount_tx: string;
      reference_no?: string;
      idempotency_key: string;
    }
  ): PaymentRecord {
    return this.withTx(() => {
      const existing = this.db
        .prepare('SELECT resource_id FROM sync_idempotency_keys WHERE company_id = ? AND idempotency_key = ?')
        .get(companyId, input.idempotency_key) as { resource_id: string } | undefined;
      if (existing) {
        return this.listPayments(companyId).find((p) => p.id === existing.resource_id)!;
      }

      const party = this.db
        .prepare('SELECT * FROM parties WHERE company_id = ? AND id = ? AND party_type = ?')
        .get(companyId, input.party_id, input.party_type) as { id: string; balance_base: string; name_ar: string } | undefined;
      if (!party) throw new Error(`${input.party_type} not found`);

      const settRate = input.settlement_rate || this.getCurrencyRate(companyId, input.currency_code);
      const histRate = input.historical_rate || settRate;
      const fx = calculateRealizedFxDifference({
        amountTx: input.amount_tx,
        historicalRate: histRate,
        settlementRate: settRate,
        partyType: input.party_type,
      });

      const paymentId = newId();
      const paymentNo = this.nextDocNumber(companyId, 'payments', 'payment_no', input.party_type === 'CUSTOMER' ? 'REC' : 'PAY');
      const now = new Date().toISOString();
      const direction = input.party_type === 'CUSTOMER' ? 'INBOUND' : 'OUTBOUND';

      const cashAcc = this.getAccountByRole(companyId, input.method === 'CASH' ? 'CASH' : 'BANK');
      const controlAcc = this.getAccountByRole(companyId, input.party_type === 'CUSTOMER' ? 'AR' : 'AP');
      const fxGainAcc = this.getAccountByRole(companyId, 'FX_GAIN');
      const fxLossAcc = this.getAccountByRole(companyId, 'FX_LOSS');
      const fxDiff = d(fx.gainLossSigned);

      const journalLines: Parameters<ErpService['postBalancedJournalInternal']>[0]['lines'] = [];
      if (input.party_type === 'CUSTOMER') {
        journalLines.push({ accountId: cashAcc.id, currencyCode: input.currency_code, exchangeRate: settRate, debitTx: input.amount_tx, creditTx: '0.00', debitBase: fx.settlementBase, creditBase: '0.00', memo: paymentNo });
        journalLines.push({ accountId: controlAcc.id, partyType: 'CUSTOMER', partyId: input.party_id, currencyCode: input.currency_code, exchangeRate: histRate, debitTx: '0.00', creditTx: input.amount_tx, debitBase: '0.00', creditBase: fx.historicalBase, memo: paymentNo });
        if (fxDiff.gt(0)) {
          journalLines.push({ accountId: fxGainAcc.id, currencyCode: input.currency_code, exchangeRate: settRate, debitTx: '0.00', creditTx: '0.00', debitBase: '0.00', creditBase: fxDiff.toFixed(2), memo: 'Realized FX Gain' });
        } else if (fxDiff.lt(0)) {
          journalLines.push({ accountId: fxLossAcc.id, currencyCode: input.currency_code, exchangeRate: settRate, debitTx: '0.00', creditTx: '0.00', debitBase: fxDiff.abs().toFixed(2), creditBase: '0.00', memo: 'Realized FX Loss' });
        }
      } else {
        journalLines.push({ accountId: controlAcc.id, partyType: 'SUPPLIER', partyId: input.party_id, currencyCode: input.currency_code, exchangeRate: histRate, debitTx: input.amount_tx, creditTx: '0.00', debitBase: fx.historicalBase, creditBase: '0.00', memo: paymentNo });
        journalLines.push({ accountId: cashAcc.id, currencyCode: input.currency_code, exchangeRate: settRate, debitTx: '0.00', creditTx: input.amount_tx, debitBase: '0.00', creditBase: fx.settlementBase, memo: paymentNo });
        if (fxDiff.gt(0)) {
          journalLines.push({ accountId: fxGainAcc.id, currencyCode: input.currency_code, exchangeRate: settRate, debitTx: '0.00', creditTx: '0.00', debitBase: '0.00', creditBase: fxDiff.toFixed(2), memo: 'Realized FX Gain' });
        } else if (fxDiff.lt(0)) {
          journalLines.push({ accountId: fxLossAcc.id, currencyCode: input.currency_code, exchangeRate: settRate, debitTx: '0.00', creditTx: '0.00', debitBase: fxDiff.abs().toFixed(2), creditBase: '0.00', memo: 'Realized FX Loss' });
        }
      }

      const je = this.postBalancedJournalInternal({
        companyId,
        sourceType: direction === 'INBOUND' ? 'CUSTOMER_RECEIPT' : 'SUPPLIER_PAYMENT',
        sourceId: paymentId,
        description: `${direction === 'INBOUND' ? 'سند قبض عميل / Customer Receipt' : 'سند صرف مورد / Supplier Payment'} ${paymentNo} — ${party.name_ar}`,
        createdBy: actorEmail,
        lines: journalLines,
      });

      this.db
        .prepare(
          `INSERT INTO payments (
            id, company_id, payment_no, direction, party_type, party_id, method,
            currency_code, exchange_rate, amount_tx, amount_base, fx_gain_loss_base,
            reference_no, journal_entry_id, idempotency_key, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          paymentId,
          companyId,
          paymentNo,
          direction,
          input.party_type,
          input.party_id,
          input.method,
          input.currency_code,
          settRate,
          roundMoney(input.amount_tx),
          fx.settlementBase,
          fx.gainLossSigned,
          input.reference_no ?? '',
          je.id,
          input.idempotency_key,
          now
        );

      const newBal = d(party.balance_base).sub(d(fx.historicalBase)).toFixed(2);
      this.db.prepare('UPDATE parties SET balance_base = ? WHERE id = ?').run(newBal, input.party_id);

      this.db
        .prepare(
          `INSERT INTO sync_idempotency_keys (company_id, idempotency_key, operation, resource_id, response_json, created_at)
           VALUES (?, ?, 'PAYMENT', ?, ?, ?)`
        )
        .run(companyId, input.idempotency_key, paymentId, JSON.stringify({ paymentId, paymentNo }), now);

      this.appendAudit(companyId, actorEmail, `POST_${direction}_PAYMENT`, 'PAYMENT', paymentId, `${paymentNo} (${input.amount_tx} ${input.currency_code})`);
      return this.listPayments(companyId).find((p) => p.id === paymentId)!;
    });
  }

  recordExpense(
    companyId: string,
    actorEmail: string,
    input: {
      branch_id?: string;
      expense_account_id: string;
      payment_method: 'CASH' | 'BANK';
      currency_code: string;
      amount_tx: string;
      tax_rate?: string;
      description: string;
      idempotency_key: string;
    }
  ): ExpenseRecord {
    return this.withTx(() => {
      const existing = this.db
        .prepare('SELECT resource_id FROM sync_idempotency_keys WHERE company_id = ? AND idempotency_key = ?')
        .get(companyId, input.idempotency_key) as { resource_id: string } | undefined;
      if (existing) {
        return this.listExpenses(companyId).find((e) => e.id === existing.resource_id)!;
      }

      const expAcc = this.db
        .prepare('SELECT * FROM accounts WHERE company_id = ? AND id = ? AND account_type = ?')
        .get(companyId, input.expense_account_id, 'EXPENSE') as Account | undefined;
      if (!expAcc) throw new Error('Expense account not found');

      const branchId = input.branch_id || (this.db.prepare('SELECT id FROM branches WHERE company_id = ? LIMIT 1').get(companyId) as { id: string }).id;
      const fxRate = this.getCurrencyRate(companyId, input.currency_code);
      const calc = calculateLineTotals({
        qty: '1',
        unitPrice: input.amount_tx,
        taxRatePercent: input.tax_rate ?? '0',
        taxMode: 'EXCLUSIVE',
      });
      const totalBase = d(calc.gross_tx).mul(d(fxRate)).toDecimalPlaces(2);
      const netBase = d(calc.net_tx).mul(d(fxRate)).toDecimalPlaces(2);
      const taxBase = totalBase.sub(netBase);

      const cashAcc = this.getAccountByRole(companyId, input.payment_method);
      const inVatAcc = this.getAccountByRole(companyId, 'INPUT_VAT');
      const expId = newId();
      const expNo = this.nextDocNumber(companyId, 'expenses', 'expense_no', 'EXP');
      const now = new Date().toISOString();

      const lines: Parameters<ErpService['postBalancedJournalInternal']>[0]['lines'] = [
        { accountId: expAcc.id, currencyCode: input.currency_code, exchangeRate: fxRate, debitTx: calc.net_tx, creditTx: '0.00', debitBase: netBase.toFixed(2), creditBase: '0.00', memo: input.description },
      ];
      if (taxBase.gt(0)) {
        lines.push({ accountId: inVatAcc.id, currencyCode: input.currency_code, exchangeRate: fxRate, debitTx: calc.tax_tx, creditTx: '0.00', debitBase: taxBase.toFixed(2), creditBase: '0.00', memo: `${expNo} VAT` });
      }
      lines.push({ accountId: cashAcc.id, currencyCode: input.currency_code, exchangeRate: fxRate, debitTx: '0.00', creditTx: calc.gross_tx, debitBase: '0.00', creditBase: totalBase.toFixed(2), memo: expNo });

      const je = this.postBalancedJournalInternal({
        companyId,
        sourceType: 'EXPENSE',
        sourceId: expId,
        description: `مصروف / Expense ${expNo}: ${input.description}`,
        createdBy: actorEmail,
        lines,
      });

      this.db
        .prepare(
          `INSERT INTO expenses (
            id, company_id, branch_id, expense_no, expense_account_id, payment_method,
            currency_code, exchange_rate, amount_tx, tax_tx, total_tx, total_base,
            description, journal_entry_id, idempotency_key, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          expId,
          companyId,
          branchId,
          expNo,
          expAcc.id,
          input.payment_method,
          input.currency_code,
          fxRate,
          calc.net_tx,
          calc.tax_tx,
          calc.gross_tx,
          totalBase.toFixed(2),
          input.description,
          je.id,
          input.idempotency_key,
          now
        );

      this.db
        .prepare(
          `INSERT INTO sync_idempotency_keys (company_id, idempotency_key, operation, resource_id, response_json, created_at)
           VALUES (?, ?, 'EXPENSE', ?, ?, ?)`
        )
        .run(companyId, input.idempotency_key, expId, JSON.stringify({ expId, expNo }), now);

      this.appendAudit(companyId, actorEmail, 'POST_EXPENSE', 'EXPENSE', expId, `${expNo}: ${input.description}`);
      return this.listExpenses(companyId).find((e) => e.id === expId)!;
    });
  }

  createManualJournal(
    companyId: string,
    actorEmail: string,
    input: {
      description: string;
      entry_date?: string;
      lines: Array<{ account_id: string; debit_base: string; credit_base: string; memo?: string }>;
    }
  ): JournalEntry {
    return this.withTx(() => {
      const company = this.getCompany(companyId)!;
      const mapped = input.lines.map((l) => {
        const acc = this.db.prepare('SELECT id FROM accounts WHERE company_id = ? AND id = ?').get(companyId, l.account_id);
        if (!acc) throw new Error(`Account ${l.account_id} not found`);
        return {
          accountId: l.account_id,
          currencyCode: company.base_currency,
          exchangeRate: '1.0000',
          debitTx: roundMoney(l.debit_base || '0'),
          creditTx: roundMoney(l.credit_base || '0'),
          debitBase: roundMoney(l.debit_base || '0'),
          creditBase: roundMoney(l.credit_base || '0'),
          memo: l.memo ?? '',
        };
      });

      const je = this.postBalancedJournalInternal({
        companyId,
        sourceType: 'MANUAL_JOURNAL',
        sourceId: null,
        description: input.description,
        entryDate: input.entry_date,
        createdBy: actorEmail,
        lines: mapped,
      });

      this.appendAudit(companyId, actorEmail, 'POST_MANUAL_JOURNAL', 'JOURNAL_ENTRY', je.id, `Posted ${je.entry_no}: ${input.description}`);
      return je;
    });
  }

  reverseJournalEntry(companyId: string, actorEmail: string, entryId: string, reason: string): JournalEntry {
    return this.withTx(() => {
      const orig = this.getJournalEntryById(companyId, entryId);
      if (!orig) throw new Error('Journal entry not found');
      if (orig.reversed_by_entry_id) throw new Error('Journal entry has already been reversed');
      if (!reason.trim()) throw new Error('Reversal reason is required');

      const inverted = orig.lines.map((l) => ({
        accountId: l.account_id,
        partyType: l.party_type,
        partyId: l.party_id,
        currencyCode: l.currency_code,
        exchangeRate: l.exchange_rate,
        debitTx: l.credit_tx,
        creditTx: l.debit_tx,
        debitBase: l.credit_base,
        creditBase: l.debit_base,
        memo: `Reversal of ${orig.entry_no}: ${reason}`,
      }));

      const rev = this.postBalancedJournalInternal({
        companyId,
        sourceType: 'REVERSAL',
        sourceId: orig.id,
        description: `عكس قيد / Reversal of ${orig.entry_no}: ${reason}`,
        reversesEntryId: orig.id,
        createdBy: actorEmail,
        lines: inverted,
      });

      this.db
        .prepare(
          `INSERT INTO journal_reversals (company_id, original_entry_id, reversal_entry_id, reason, reversed_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(companyId, orig.id, rev.id, reason.trim(), actorEmail, new Date().toISOString());

      this.appendAudit(companyId, actorEmail, 'REVERSE_JOURNAL', 'JOURNAL_ENTRY', orig.id, `Reversed ${orig.entry_no} via ${rev.entry_no}`);
      return rev;
    });
  }

  createAccount(
    companyId: string,
    actorEmail: string,
    input: { code: string; name_ar: string; name_en?: string; account_type: AccountType }
  ): Account {
    return this.withTx(() => {
      const id = newId();
      const normal = input.account_type === 'ASSET' || input.account_type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
      this.db
        .prepare(
          `INSERT INTO accounts (id, company_id, code, name_ar, name_en, account_type, normal_balance, system_role, is_control)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0)`
        )
        .run(id, companyId, input.code.trim(), input.name_ar.trim(), (input.name_en || input.name_ar).trim(), input.account_type, normal);
      this.appendAudit(companyId, actorEmail, 'CREATE_ACCOUNT', 'ACCOUNT', id, `Created account ${input.code}`);
      return this.listAccountsWithBalances(companyId).find((a) => a.id === id)!;
    });
  }

  listAccountsWithBalances(companyId: string): Account[] {
    const accounts = this.db.prepare('SELECT * FROM accounts WHERE company_id = ? ORDER BY code ASC').all(companyId) as Array<{
      id: string;
      company_id: string;
      code: string;
      name_ar: string;
      name_en: string;
      account_type: AccountType;
      normal_balance: 'DEBIT' | 'CREDIT';
      system_role: string | null;
      is_control: number;
    }>;

    const lineRows = this.db
      .prepare('SELECT account_id, debit_base, credit_base FROM journal_lines WHERE company_id = ?')
      .all(companyId) as Array<{ account_id: string; debit_base: string; credit_base: string }>;

    const sums = new Map<string, { dr: ReturnType<typeof d>; cr: ReturnType<typeof d> }>();
    for (const l of lineRows) {
      const cur = sums.get(l.account_id) ?? { dr: d(0), cr: d(0) };
      cur.dr = cur.dr.add(d(l.debit_base));
      cur.cr = cur.cr.add(d(l.credit_base));
      sums.set(l.account_id, cur);
    }

    return accounts.map((a) => {
      const s = sums.get(a.id) ?? { dr: d(0), cr: d(0) };
      const net = a.normal_balance === 'DEBIT' ? s.dr.sub(s.cr) : s.cr.sub(s.dr);
      return {
        ...a,
        is_control: Boolean(a.is_control),
        balance_base: net.toFixed(2),
      };
    });
  }

  getJournalEntryById(companyId: string, entryId: string): JournalEntry | null {
    const row = this.db
      .prepare(
        `SELECT je.*, jr.reversal_entry_id AS reversed_by_entry_id
         FROM journal_entries je
         LEFT JOIN journal_reversals jr ON jr.company_id = je.company_id AND jr.original_entry_id = je.id
         WHERE je.company_id = ? AND je.id = ?`
      )
      .get(companyId, entryId) as (Omit<JournalEntry, 'lines'>) | undefined;
    if (!row) return null;

    const lines = this.db
      .prepare(
        `SELECT jl.*, a.code AS account_code, a.name_ar AS account_name_ar, a.name_en AS account_name_en
         FROM journal_lines jl
         JOIN accounts a ON a.id = jl.account_id
         WHERE jl.company_id = ? AND jl.journal_entry_id = ?
         ORDER BY jl.rowid ASC`
      )
      .all(companyId, entryId) as unknown as JournalLine[];

    return { ...row, lines };
  }

  listJournalEntries(companyId: string): JournalEntry[] {
    const headers = this.db
      .prepare(
        `SELECT je.*, jr.reversal_entry_id AS reversed_by_entry_id
         FROM journal_entries je
         LEFT JOIN journal_reversals jr ON jr.company_id = je.company_id AND jr.original_entry_id = je.id
         WHERE je.company_id = ?
         ORDER BY je.created_at DESC, je.rowid DESC`
      )
      .all(companyId) as Array<Omit<JournalEntry, 'lines'>>;

    const allLines = this.db
      .prepare(
        `SELECT jl.*, a.code AS account_code, a.name_ar AS account_name_ar, a.name_en AS account_name_en
         FROM journal_lines jl
         JOIN accounts a ON a.id = jl.account_id
         WHERE jl.company_id = ?
         ORDER BY jl.rowid ASC`
      )
      .all(companyId) as unknown as JournalLine[];

    const byEntry = new Map<string, JournalLine[]>();
    for (const l of allLines) {
      const arr = byEntry.get(l.journal_entry_id) ?? [];
      arr.push(l);
      byEntry.set(l.journal_entry_id, arr);
    }

    return headers.map((h) => ({ ...h, lines: byEntry.get(h.id) ?? [] }));
  }

  listSales(companyId: string): SalesInvoice[] {
    const invoices = this.db
      .prepare(
        `SELECT si.*,
                COALESCE(p.name_ar, 'عميل نقدي') AS customer_name_ar,
                COALESCE(p.name_en, 'Walk-in Cash Customer') AS customer_name_en
         FROM sales_invoices si
         LEFT JOIN parties p ON p.id = si.customer_id
         WHERE si.company_id = ?
         ORDER BY si.created_at DESC, si.rowid DESC`
      )
      .all(companyId) as unknown as SalesInvoice[];

    const lines = this.db
      .prepare(
        `SELECT sil.*, pr.name_ar AS product_name_ar, pr.name_en AS product_name_en
         FROM sales_invoice_lines sil
         JOIN products pr ON pr.id = sil.product_id
         WHERE sil.company_id = ?`
      )
      .all(companyId) as unknown as SalesInvoiceLine[];

    const byInv = new Map<string, SalesInvoiceLine[]>();
    for (const l of lines) {
      const arr = byInv.get(l.invoice_id) ?? [];
      arr.push(l);
      byInv.set(l.invoice_id, arr);
    }
    return invoices.map((inv) => ({ ...inv, lines: byInv.get(inv.id) ?? [] }));
  }

  listPurchases(companyId: string): PurchaseInvoice[] {
    return this.db
      .prepare(
        `SELECT pi.*, p.name_ar AS supplier_name_ar, p.name_en AS supplier_name_en
         FROM purchase_invoices pi
         JOIN parties p ON p.id = pi.supplier_id
         WHERE pi.company_id = ?
         ORDER BY pi.created_at DESC, pi.rowid DESC`
      )
      .all(companyId) as unknown as PurchaseInvoice[];
  }

  listPayments(companyId: string): PaymentRecord[] {
    return this.db
      .prepare(
        `SELECT pay.*, p.name_ar AS party_name_ar, p.name_en AS party_name_en
         FROM payments pay
         JOIN parties p ON p.id = pay.party_id
         WHERE pay.company_id = ?
         ORDER BY pay.created_at DESC, pay.rowid DESC`
      )
      .all(companyId) as unknown as PaymentRecord[];
  }

  listExpenses(companyId: string): ExpenseRecord[] {
    return this.db
      .prepare(
        `SELECT ex.*, a.name_ar AS expense_account_name_ar, a.name_en AS expense_account_name_en
         FROM expenses ex
         JOIN accounts a ON a.id = ex.expense_account_id
         WHERE ex.company_id = ?
         ORDER BY ex.created_at DESC, ex.rowid DESC`
      )
      .all(companyId) as unknown as ExpenseRecord[];
  }

  listStockMovements(companyId: string): StockMovement[] {
    return this.db
      .prepare(
        `SELECT sm.*, w.name_ar AS warehouse_name_ar, w.name_en AS warehouse_name_en,
                p.name_ar AS product_name_ar, p.name_en AS product_name_en
         FROM stock_movements sm
         JOIN warehouses w ON w.id = sm.warehouse_id
         JOIN products p ON p.id = sm.product_id
         WHERE sm.company_id = ?
         ORDER BY sm.created_at DESC, sm.rowid DESC
         LIMIT 200`
      )
      .all(companyId) as unknown as StockMovement[];
  }

  listAuditLogs(companyId: string): AuditLogRecord[] {
    return this.db
      .prepare('SELECT * FROM audit_logs WHERE company_id = ? ORDER BY rowid DESC LIMIT 150')
      .all(companyId) as unknown as AuditLogRecord[];
  }

  getFinancialStatements(companyId: string): FinancialStatements {
    const accounts = this.db.prepare('SELECT * FROM accounts WHERE company_id = ? ORDER BY code ASC').all(companyId) as Array<{
      id: string;
      code: string;
      name_ar: string;
      name_en: string;
      account_type: AccountType;
      normal_balance: 'DEBIT' | 'CREDIT';
      system_role: string | null;
    }>;

    const lines = this.db
      .prepare('SELECT account_id, debit_base, credit_base FROM journal_lines WHERE company_id = ?')
      .all(companyId) as Array<{ account_id: string; debit_base: string; credit_base: string }>;

    const totals = new Map<string, { dr: ReturnType<typeof d>; cr: ReturnType<typeof d> }>();
    for (const l of lines) {
      const cur = totals.get(l.account_id) ?? { dr: d(0), cr: d(0) };
      cur.dr = cur.dr.add(d(l.debit_base));
      cur.cr = cur.cr.add(d(l.credit_base));
      totals.set(l.account_id, cur);
    }

    let assets = d(0);
    let liabilities = d(0);
    let equity = d(0);
    let revenueNet = d(0);
    let cogsNet = d(0);
    let expensesNet = d(0);
    let fxNet = d(0);

    const trialBalance = accounts.map((a) => {
      const t = totals.get(a.id) ?? { dr: d(0), cr: d(0) };
      const net = a.normal_balance === 'DEBIT' ? t.dr.sub(t.cr) : t.cr.sub(t.dr);
      const signedCreditMinusDebit = t.cr.sub(t.dr);
      const signedDebitMinusCredit = t.dr.sub(t.cr);

      if (a.account_type === 'ASSET') assets = assets.add(signedDebitMinusCredit);
      if (a.account_type === 'LIABILITY') liabilities = liabilities.add(signedCreditMinusDebit);
      if (a.account_type === 'EQUITY') equity = equity.add(signedCreditMinusDebit);
      if (a.account_type === 'REVENUE') {
        if (a.system_role === 'FX_GAIN') fxNet = fxNet.add(signedCreditMinusDebit);
        else revenueNet = revenueNet.add(signedCreditMinusDebit);
      }
      if (a.account_type === 'EXPENSE') {
        if (a.system_role === 'COGS' || a.system_role === 'COST_VARIANCE') cogsNet = cogsNet.add(signedDebitMinusCredit);
        else if (a.system_role === 'FX_LOSS') fxNet = fxNet.sub(signedDebitMinusCredit);
        else expensesNet = expensesNet.add(signedDebitMinusCredit);
      }

      return {
        account_id: a.id,
        code: a.code,
        name_ar: a.name_ar,
        name_en: a.name_en,
        account_type: a.account_type,
        debit_base: t.dr.toFixed(2),
        credit_base: t.cr.toFixed(2),
        net_balance_base: net.toFixed(2),
      };
    });

    const grossProfit = revenueNet.sub(cogsNet);
    const netIncome = grossProfit.sub(expensesNet).add(fxNet);
    const liabPlusEquity = liabilities.add(equity).add(netIncome);
    const delta = assets.sub(liabPlusEquity);

    return {
      trial_balance: trialBalance,
      income_statement: {
        revenue_base: revenueNet.toFixed(2),
        cogs_base: cogsNet.toFixed(2),
        gross_profit_base: grossProfit.toFixed(2),
        expenses_base: expensesNet.toFixed(2),
        fx_net_base: fxNet.toFixed(2),
        net_income_base: netIncome.toFixed(2),
      },
      balance_sheet: {
        assets_base: assets.toFixed(2),
        liabilities_base: liabilities.toFixed(2),
        equity_base: equity.toFixed(2),
        net_income_base: netIncome.toFixed(2),
        liabilities_plus_equity_base: liabPlusEquity.toFixed(2),
        is_balanced: delta.eq(0),
        delta_base: delta.toFixed(2),
      },
    };
  }

  createWarehouse(
    companyId: string,
    actorEmail: string,
    input: { branch_id?: string; code?: string; name_ar: string; name_en?: string }
  ): Warehouse {
    return this.withTx(() => {
      if (!input.name_ar.trim()) throw new Error('Warehouse name is required');
      const branchId =
        input.branch_id ||
        (this.db.prepare('SELECT id FROM branches WHERE company_id = ? LIMIT 1').get(companyId) as { id: string }).id;
      const cnt = (this.db.prepare('SELECT COUNT(*) AS cnt FROM warehouses WHERE company_id = ?').get(companyId) as { cnt: number }).cnt + 1;
      const code = input.code?.trim() || `WH-${String(cnt).padStart(2, '0')}`;
      const id = newId();
      this.db
        .prepare(
          `INSERT INTO warehouses (id, company_id, branch_id, code, name_ar, name_en, is_default)
           VALUES (?, ?, ?, ?, ?, ?, 0)`
        )
        .run(id, companyId, branchId, code, input.name_ar.trim(), (input.name_en || input.name_ar).trim());
      this.appendAudit(companyId, actorEmail, 'CREATE_WAREHOUSE', 'WAREHOUSE', id, `Created warehouse ${code} (${input.name_ar})`);
      const row = this.db.prepare('SELECT * FROM warehouses WHERE id = ?').get(id) as Omit<Warehouse, 'is_default'> & { is_default: number };
      return { ...row, is_default: Boolean(row.is_default) };
    });
  }

  upsertCurrency(
    companyId: string,
    actorEmail: string,
    input: { code: string; name_ar: string; name_en: string; symbol: string; rate_to_base: string }
  ): CurrencyRate {
    return this.withTx(() => {
      const code = input.code.trim().toUpperCase();
      if (!code || code.length > 6) throw new Error('Valid currency code required');
      if (d(input.rate_to_base).lte(0)) throw new Error('Exchange rate must be positive');
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO currencies (company_id, code, name_ar, name_en, symbol, rate_to_base, decimal_places, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 2, ?)
           ON CONFLICT (company_id, code)
           DO UPDATE SET name_ar = excluded.name_ar, name_en = excluded.name_en, symbol = excluded.symbol, rate_to_base = excluded.rate_to_base, updated_at = excluded.updated_at`
        )
        .run(companyId, code, input.name_ar.trim(), input.name_en.trim(), input.symbol.trim(), roundQty(input.rate_to_base), now);
      this.appendAudit(companyId, actorEmail, 'UPSERT_CURRENCY', 'CURRENCY', code, `Configured currency ${code} = ${input.rate_to_base}`);
      return this.db.prepare('SELECT * FROM currencies WHERE company_id = ? AND code = ?').get(companyId, code) as unknown as CurrencyRate;
    });
  }

  importProductsBatch(
    companyId: string,
    actorEmail: string,
    items: Array<Parameters<ErpService['createProductInternal']>[2]>
  ): { importedCount: number; products: Product[] } {
    return this.withTx(() => {
      if (!Array.isArray(items) || items.length === 0) throw new Error('No products supplied for import');
      if (items.length > 250) throw new Error('Maximum 250 products per batch import');
      const created: Product[] = [];
      for (const item of items) {
        created.push(this.createProductInternal(companyId, actorEmail, item));
      }
      this.appendAudit(companyId, actorEmail, 'IMPORT_PRODUCTS', 'PRODUCT', companyId, `Imported ${created.length} products`);
      return { importedCount: created.length, products: created };
    });
  }

  exportCompanyBackup(companyId: string, actorEmail: string) {
    const bootstrap = this.getWorkspaceBootstrap(companyId);
    this.appendAudit(companyId, actorEmail, 'EXPORT_BACKUP', 'COMPANY', companyId, 'Exported complete company accounting & inventory backup');
    return {
      exportedAt: new Date().toISOString(),
      schemaVersion: '1.0.0',
      ...bootstrap,
    };
  }

  syncOutboxBatch(
    companyId: string,
    actorEmail: string,
    operations: Array<{
      idempotency_key: string;
      type: 'SALE';
      payload: Parameters<ErpService['createSaleInternal']>[2];
    }>
  ): { results: Array<{ idempotency_key: string; status: 'SYNCED' | 'FAILED'; invoice_no?: string; error?: string }> } {
    const results: Array<{ idempotency_key: string; status: 'SYNCED' | 'FAILED'; invoice_no?: string; error?: string }> = [];
    for (const op of operations) {
      try {
        if (op.type === 'SALE') {
          const inv = this.createSale(companyId, actorEmail, {
            ...op.payload,
            idempotency_key: op.idempotency_key,
          });
          results.push({ idempotency_key: op.idempotency_key, status: 'SYNCED', invoice_no: inv.invoice_no });
        } else {
          results.push({ idempotency_key: op.idempotency_key, status: 'FAILED', error: 'Unsupported outbox operation type' });
        }
      } catch (err) {
        results.push({
          idempotency_key: op.idempotency_key,
          status: 'FAILED',
          error: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    }
    return { results };
  }
}
