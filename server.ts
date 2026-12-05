import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase } from './server/db.ts';
import { ErpService } from './server/erpService.ts';
import { signSessionToken, verifySessionToken, type SessionClaims } from './server/auth.ts';

interface AuthenticatedRequest extends Request {
  auth?: SessionClaims;
}

function getHttpStatus(err: unknown): number {
  const msg = err instanceof Error ? err.message : '';
  if (/not found/i.test(msg)) return 404;
  if (/invalid manager pin override|permission denied|forbidden/i.test(msg)) return 403;
  if (/invalid email|password|invalid cashier|invalid manager pin|invalid shift access code|unauthorized/i.test(msg)) return 401;
  if (/exceeded|already been reversed|already been closed|required|cannot|must|rejected|insufficient|already/i.test(msg)) return 400;
  return 400;
}

export function createErpApp(customErp?: ErpService): { app: express.Express; erp: ErpService } {
  const erp = customErp ?? (() => {
    const db = openDatabase();
    const svc = new ErpService(db);
    svc.ensureDemoWorkspace();
    return svc;
  })();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const claims = verifySessionToken(token);
    if (!claims) {
      res.status(401).json({ error: 'Invalid or expired session token' });
      return;
    }
    req.auth = claims;
    next();
  };

  const requireManager = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth || req.auth.role === 'CASHIER') {
      res.status(403).json({ error: 'Forbidden: Manager privileges required' });
      return;
    }
    next();
  };

  // Health & public company/cashier discovery (only non-sensitive metadata)
  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true, service: 'POWER SOFT ERP/POS', timestamp: new Date().toISOString() });
  });

  app.get('/api/v1/companies', (_req, res) => {
    res.json({ companies: erp.listCompanies() });
  });

  app.get('/api/v1/auth/cashiers', (_req, res) => {
    res.json({ cashiers: erp.listPublicCashierDirectory() });
  });

  app.post('/api/v1/auth/demo-login', (_req, res) => {
    try {
      const demo = erp.ensureDemoWorkspace();
      const company = erp.getCompany(demo.companyId);
      if (!company || !company.is_demo) {
        res.status(403).json({ error: 'Demo workspace is unavailable' });
        return;
      }
      const auth = erp.authenticateUser(demo.demoEmail, 'DemoUser#2026', demo.companyId);
      const token = signSessionToken({
        userId: auth.user.id,
        companyId: auth.company.id,
        email: auth.user.email,
        fullName: auth.user.full_name,
        role: auth.user.role,
        canVoidInvoice: auth.user.can_void_invoice,
        canEditInvoice: auth.user.can_edit_invoice,
      });
      res.json({ token, user: auth.user, company: auth.company });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Demo login failed' });
    }
  });

  app.post('/api/v1/auth/login', (req, res) => {
    try {
      const { email, password, company_id } = req.body ?? {};
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required' });
        return;
      }
      const auth = erp.authenticateUser(String(email), String(password), company_id ? String(company_id) : undefined);
      const token = signSessionToken({
        userId: auth.user.id,
        companyId: auth.company.id,
        email: auth.user.email,
        fullName: auth.user.full_name,
        role: auth.user.role,
        canVoidInvoice: auth.user.can_void_invoice,
        canEditInvoice: auth.user.can_edit_invoice,
      });
      res.json({ token, user: auth.user, company: auth.company });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Authentication failed' });
    }
  });

  app.post('/api/v1/auth/cashier-login', (req, res) => {
    try {
      const { cashier_id, pin } = req.body ?? {};
      if (!cashier_id || !pin) {
        res.status(400).json({ error: 'Cashier selection and PIN are required' });
        return;
      }
      const auth = erp.authenticateCashierByPin(String(cashier_id), String(pin));
      const token = signSessionToken({
        userId: auth.user.id,
        companyId: auth.company.id,
        email: auth.user.email,
        fullName: auth.user.full_name,
        role: auth.user.role,
        canVoidInvoice: auth.user.can_void_invoice,
        canEditInvoice: auth.user.can_edit_invoice,
      });
      res.json({ token, user: auth.user, company: auth.company });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Cashier authentication failed' });
    }
  });

  app.post('/api/v1/auth/shift-login', (req, res) => {
    try {
      const { shift_access_code, company_id } = req.body ?? {};
      if (!shift_access_code || !String(shift_access_code).trim()) {
        res.status(400).json({ error: 'Shift Access Code is required' });
        return;
      }
      const auth = erp.authenticateByShiftAccessCode(
        String(shift_access_code),
        company_id ? String(company_id) : undefined
      );
      const token = signSessionToken({
        userId: auth.user.id,
        companyId: auth.company.id,
        email: auth.user.email,
        fullName: auth.user.full_name,
        role: auth.user.role,
        canVoidInvoice: auth.user.can_void_invoice,
        canEditInvoice: auth.user.can_edit_invoice,
        shiftId: auth.user.shift_id,
        terminalId: auth.user.terminal_id,
      });
      res.json({ token, user: auth.user, company: auth.company, session: auth.session });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Shift authentication failed';
      const status = /already been closed/i.test(msg) ? 409 : 401;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/v1/auth/manager-pin-login', (req, res) => {
    try {
      const { company_id, pin, email } = req.body ?? {};
      if (!pin) {
        res.status(400).json({ error: 'Manager PIN is required' });
        return;
      }
      const companies = erp.listCompanies();
      const targetCompanyId = company_id
        ? String(company_id)
        : (companies.find((c) => c.is_demo)?.id ?? companies[0]?.id ?? '');
      if (!targetCompanyId) {
        res.status(404).json({ error: 'No company available' });
        return;
      }
      const auth = erp.authenticateManagerByPin(targetCompanyId, String(pin), email ? String(email) : undefined);
      const token = signSessionToken({
        userId: auth.user.id,
        companyId: auth.company.id,
        email: auth.user.email,
        fullName: auth.user.full_name,
        role: auth.user.role,
        canVoidInvoice: true,
        canEditInvoice: true,
      });
      res.json({ token, user: auth.user, company: auth.company });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Manager PIN login failed' });
    }
  });

  app.post('/api/v1/auth/manager-pin', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const result = erp.updateManagerPin(req.auth!.companyId, req.auth!.userId, req.auth!.email, String(req.body?.pin ?? ''));
      res.json(result);
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to update Manager PIN' });
    }
  });

  app.post('/api/v1/auth/register', (req, res) => {
    try {
      const body = req.body ?? {};
      const result = erp.registerCompanyAndUser({
        company_name_ar: String(body.company_name_ar ?? ''),
        company_name_en: String(body.company_name_en ?? body.company_name_ar ?? ''),
        base_currency: String(body.base_currency ?? 'YER'),
        price_tax_mode: body.price_tax_mode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE',
        default_tax_rate: String(body.default_tax_rate ?? '5.00'),
        full_name: String(body.full_name ?? ''),
        email: String(body.email ?? ''),
        password: String(body.password ?? ''),
        manager_pin: body.manager_pin ? String(body.manager_pin) : undefined,
        opening_cash: body.opening_cash ? String(body.opening_cash) : '0',
      });
      const token = signSessionToken({
        userId: result.user.id,
        companyId: result.company.id,
        email: result.user.email,
        fullName: result.user.full_name,
        role: result.user.role,
        canVoidInvoice: result.user.can_void_invoice,
        canEditInvoice: result.user.can_edit_invoice,
      });
      res.status(201).json({ token, user: result.user, company: result.company });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Registration failed' });
    }
  });

  // Protected Tenant-Scoped Routes (companyId derived strictly from verified Bearer token)
  app.get('/api/v1/bootstrap', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const data = erp.getWorkspaceBootstrap(req.auth!.companyId, {
        userId: req.auth!.userId,
        role: req.auth!.role,
        shiftId: req.auth!.shiftId,
      });
      res.json(data);
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to load workspace' });
    }
  });

  // POS Shift / Cash Register Sessions
  app.get('/api/v1/pos/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      if (req.auth!.role === 'CASHIER') {
        const list = erp
          .listCashSessions(req.auth!.companyId, req.auth!.userId)
          .filter((s) => !req.auth!.shiftId || s.id === req.auth!.shiftId)
          .map((s) => erp.redactSessionForCashier(s));
        res.json({ sessions: list });
        return;
      }
      res.json({ sessions: erp.listCashSessions(req.auth!.companyId) });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to fetch sessions' });
    }
  });

  app.post('/api/v1/pos/sessions', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const session = erp.createPreAuthorizedShift(req.auth!.companyId, req.auth!.email, req.body ?? {});
      res.status(201).json({ session });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to pre-authorize shift' });
    }
  });

  app.post('/api/v1/pos/sessions/open', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const session = erp.openCashSession(
        req.auth!.companyId,
        { userId: req.auth!.userId, email: req.auth!.email, fullName: req.auth!.fullName },
        req.body ?? {}
      );
      res.status(201).json({ session });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to open shift' });
    }
  });

  app.post('/api/v1/pos/sessions/:id/close', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const session = erp.closeCashSession(
        req.auth!.companyId,
        {
          userId: req.auth!.userId,
          email: req.auth!.email,
          role: req.auth!.role,
          shiftId: req.auth!.shiftId,
        },
        String(req.params.id),
        req.body ?? {}
      );
      res.json({
        session: req.auth!.role === 'CASHIER' ? erp.redactSessionForCashier(session) : session,
      });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to close shift' });
    }
  });

  app.post('/api/v1/pos/sessions/:id/review', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const session = erp.reviewCashSession(
        req.auth!.companyId,
        req.auth!.email,
        String(req.params.id),
        req.body?.notes ? String(req.body.notes) : undefined
      );
      res.json({ session });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to review shift' });
    }
  });

  // POS Post-Checkout Void & Edit (controlled with permission / Manager PIN override + mandatory reason)
  app.post('/api/v1/pos/invoices/:id/void', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const invoice = erp.voidSalesInvoice(
        req.auth!.companyId,
        { userId: req.auth!.userId, email: req.auth!.email, fullName: req.auth!.fullName, role: req.auth!.role },
        String(req.params.id),
        req.body ?? {}
      );
      res.json({ invoice });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to void invoice' });
    }
  });

  app.post('/api/v1/pos/invoices/:id/edit', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const invoice = erp.editSalesInvoice(
        req.auth!.companyId,
        { userId: req.auth!.userId, email: req.auth!.email, fullName: req.auth!.fullName, role: req.auth!.role },
        String(req.params.id),
        req.body ?? {}
      );
      res.json({ invoice });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to edit invoice' });
    }
  });

  // Staff & Cashier Management (Manager Only)
  app.get('/api/v1/staff', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      res.json({ staff: erp.listStaffMembers(req.auth!.companyId) });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to load staff' });
    }
  });

  app.post('/api/v1/staff/cashiers', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const member = erp.createCashier(req.auth!.companyId, req.auth!.email, req.body ?? {});
      res.status(201).json({ member });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to create cashier' });
    }
  });

  app.patch('/api/v1/staff/cashiers/:id', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const member = erp.updateCashier(req.auth!.companyId, req.auth!.email, String(req.params.id), req.body ?? {});
      res.json({ member });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to update cashier' });
    }
  });

  // Back-Office Inventory & Product Routes (Manager Only)
  app.post('/api/v1/products', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const product = erp.createProduct(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ product });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Failed to create product' });
    }
  });

  app.post('/api/v1/products/import', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const result = erp.importProductsBatch(req.auth!.companyId, req.auth!.email, items);
      res.status(201).json(result);
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Product import failed' });
    }
  });

  app.post('/api/v1/inventory/adjust-or-transfer', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const result = erp.adjustOrTransferStock(req.auth!.companyId, req.auth!.email, req.body);
      res.json(result);
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Inventory operation failed' });
    }
  });

  app.post('/api/v1/warehouses', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const warehouse = erp.createWarehouse(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ warehouse });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Warehouse creation failed' });
    }
  });

  app.post('/api/v1/parties', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      if (req.auth!.role === 'CASHIER' && req.body?.party_type !== 'CUSTOMER') {
        res.status(403).json({ error: 'Forbidden: Cashiers may only add POS customers' });
        return;
      }
      const party = erp.createParty(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ party });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Party creation failed' });
    }
  });

  app.post('/api/v1/sales', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const invoice = erp.createSale(req.auth!.companyId, req.auth!.email, req.body, {
        userId: req.auth!.userId,
        fullName: req.auth!.fullName,
        role: req.auth!.role,
        shiftId: req.auth!.shiftId,
        terminalId: req.auth!.terminalId,
      });
      res.status(201).json({ invoice });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Sale posting failed' });
    }
  });

  app.post('/api/v1/purchases', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const invoice = erp.createPurchase(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ invoice });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Purchase posting failed' });
    }
  });

  app.post('/api/v1/payments', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const payment = erp.recordPartyPayment(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ payment });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Payment posting failed' });
    }
  });

  app.post('/api/v1/expenses', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const expense = erp.recordExpense(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ expense });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Expense posting failed' });
    }
  });

  app.post('/api/v1/accounts', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const account = erp.createAccount(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ account });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Account creation failed' });
    }
  });

  app.post('/api/v1/journals', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const journal = erp.createManualJournal(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ journal });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Journal posting failed' });
    }
  });

  app.post('/api/v1/journals/:id/reverse', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const reason = String(req.body?.reason ?? '');
      const reversal = erp.reverseJournalEntry(req.auth!.companyId, req.auth!.email, String(req.params.id), reason);
      res.status(201).json({ journal: reversal });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Journal reversal failed' });
    }
  });

  app.patch('/api/v1/currencies/:code', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const currency = erp.updateCurrencyRate(
        req.auth!.companyId,
        req.auth!.email,
        String(req.params.code).toUpperCase(),
        String(req.body?.rate_to_base ?? '')
      );
      res.json({ currency });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Currency update failed' });
    }
  });

  app.post('/api/v1/currencies', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const currency = erp.upsertCurrency(req.auth!.companyId, req.auth!.email, req.body);
      res.status(201).json({ currency });
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Currency save failed' });
    }
  });

  app.post('/api/v1/sync/push', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const operations = Array.isArray(req.body?.operations) ? req.body.operations : [];
      const result = erp.syncOutboxBatch(req.auth!.companyId, req.auth!.email, operations, {
        userId: req.auth!.userId,
        fullName: req.auth!.fullName,
        role: req.auth!.role,
        shiftId: req.auth!.shiftId,
        terminalId: req.auth!.terminalId,
      });
      res.json(result);
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Sync batch failed' });
    }
  });

  app.get('/api/v1/backup/export', requireAuth, requireManager, (req: AuthenticatedRequest, res) => {
    try {
      const backup = erp.exportCompanyBackup(req.auth!.companyId, req.auth!.email);
      res.json(backup);
    } catch (err) {
      res.status(getHttpStatus(err)).json({ error: err instanceof Error ? err.message : 'Backup export failed' });
    }
  });

  // Catch unknown API routes cleanly as JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return { app, erp };
}

async function startServer(): Promise<void> {
  const { app } = createErpApp();
  const port = Number(process.env.PORT ?? 3000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`POWER SOFT server listening on http://0.0.0.0:${port}`);
  });
}

const isEntrypoint = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start POWER SOFT server:', err);
    process.exit(1);
  });
}
