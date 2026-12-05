import { Router, type Request, type Response, type NextFunction } from 'express';
import { getPrincipal, requireNamespaceGrant, requireTableGrant } from '../../auth/middleware';
import { FABRIC_RECORDS_GRANT_TABLE } from '../../fabric/record-store';
import { fabricVersionGate } from '../../fabric/record-validation';
import { mutateScopedRecord, readScopedRecord, ScopedRecordError } from '../../fabric/scoped-record-store';
import { resolveNamespacesPath } from '../../config';
import { validExpectedRevision } from './fabric-records';

export function createFabricScopedRecordsRoutes(options: { namespacesPath?: string } = {}): Router {
  const router = Router();
  router.use((req, _res, next) => { if (req.path !== '/scoped-records' && !req.path.startsWith('/scoped-records/')) return next('router'); next(); });
  const ns = (req: Request): string => req.method === 'POST' ? String(req.body?.project_ns ?? '') : typeof req.query.namespace === 'string' ? req.query.namespace : '';
  router.use((req, res, next) => { const gate = fabricVersionGate(req.get('x-fabric-version')); if (gate) { res.status(400).json(gate); return; } next(); });
  router.use((req, res, next) => {
    const principal = getPrincipal(req);
    if (!principal || !principal.authenticated || principal.tokenType !== 'apikey' || !principal.roles || principal.roles.includes('admin') || !principal.namespaces || !principal.tableGrants) { res.status(403).json({ error: 'Scoped API key and explicit grants required', code: 'FORBIDDEN' }); return; }
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(ns(req))) { res.status(400).json({error: 'Invalid namespace', code: 'VALIDATION_ERROR'}); return; }
    next();
  });
  router.use(requireNamespaceGrant(ns));
  router.use((req, res, next) => requireTableGrant(ns, () => FABRIC_RECORDS_GRANT_TABLE, req.method === 'GET' ? 'read' : 'write')(req, res, next));
  const run = (verb: 'create' | 'update' | 'delete') => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new ScopedRecordError(400, 'FABRIC_BODY_INVALID', 'JSON body required');
      if (verb !== 'create' && !validExpectedRevision(req.body.expected_revision)) throw new ScopedRecordError(400, 'FABRIC_BODY_INVALID', 'expected_revision must be a positive integer');
      const idem = req.get('idempotency-key') ?? req.body.idempotency_key;
      if (idem !== undefined && (typeof idem !== 'string' || !idem.trim() || idem.length > 256)) throw new ScopedRecordError(400, 'FABRIC_BODY_INVALID', 'Invalid idempotency key');
      const result = await mutateScopedRecord({root: options.namespacesPath ?? resolveNamespacesPath(), ns: ns(req), id: verb === 'create' ? undefined : String(req.params.id), verb, body: req.body, principal: getPrincipal(req)!, idem: req.get('idempotency-key') ?? req.body.idempotency_key});
      if (result.replay) res.setHeader('Idempotent-Replayed', 'true');
      res.status(result.status).json(result.body);
    } catch (error) { next(error); }
  };
  router.post('/scoped-records', run('create'));
  router.patch('/scoped-records/:id', run('update'));
  router.delete('/scoped-records/:id', run('delete'));
  router.get('/scoped-records/:id', (req, res, next) => {
    try {
      const record = readScopedRecord(options.namespacesPath ?? resolveNamespacesPath(), ns(req), req.params.id);
      if (!record) throw new ScopedRecordError(404, 'RECORD_NOT_FOUND', 'Record not found');
      if (record.tombstone) { res.status(410).json({error: 'Record deleted', code: 'RECORD_DELETED', record_id: record.record_id, revision: record.revision, tombstone: true}); return; }
      res.json(record);
    } catch (error) { next(error); }
  });
  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => { if (error instanceof ScopedRecordError) { res.status(error.status).json({error: error.message, code: error.code}); return; } next(error); });
  return router;
}
