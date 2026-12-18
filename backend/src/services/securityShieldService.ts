import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/prisma';
import { sendAdminWebPush } from './adminWebPushService';

interface BanRecord {
  key: string;
  type: 'IP' | 'DEVICE' | 'USER';
  reason: string;
  expiresAt: number;
  createdAt: number;
}

interface SecurityConfigState {
  emergencyLockdown: boolean;
  lockdownMessage: string;
  minPassengerVersionCode: number;
  minDriverVersionCode: number;
  autoShieldEnabled: boolean;
  fetchedAt: number;
}

const activeBans = new Map<string, BanRecord>();
const adminLoginFailures = new Map<string, { count: number; firstAt: number }>();
const deviceAbuseCounter = new Map<string, { count: number; firstAt: number }>();
const recentAlertTimestamps = new Map<string, number>();

let cachedConfig: SecurityConfigState = {
  emergencyLockdown: false,
  lockdownMessage:
    'O Nô Bai 245 está em manutenção preventiva de segurança. Corridas em andamento continuam normalmente. Voltamos em instantes.',
  minPassengerVersionCode: 1,
  minDriverVersionCode: 1,
  autoShieldEnabled: true,
  fetchedAt: 0,
};

let tableInitialized = false;
let bansHydrated = false;
let bansHydratingPromise: Promise<void> | null = null;

async function hydrateActiveBansFromDb(): Promise<void> {
  if (bansHydrated) return;
  if (bansHydratingPromise) return bansHydratingPromise;

  bansHydratingPromise = (async () => {
    try {
      await ensureSecurityTable();
      const rows = await prisma.$queryRawUnsafe<Array<{
        category: string;
        ipAddress: string | null;
        deviceId: string | null;
        details: string | null;
        blockedUntil: Date;
        createdAt: Date;
      }>>(
        `SELECT "category", "ipAddress", "deviceId", "details", "blockedUntil", "createdAt"
         FROM "SecurityIncident"
         WHERE "blockedUntil" IS NOT NULL
           AND "blockedUntil" > NOW()
         ORDER BY "createdAt" DESC
         LIMIT 200`
      );
      const now = Date.now();
      for (const row of rows) {
        const expMs = new Date(row.blockedUntil).getTime();
        const createdMs = new Date(row.createdAt).getTime();
        if (!Number.isFinite(expMs) || expMs <= now) continue;
        const reason = (row.details || row.category || 'Bloqueio automático').slice(0, 160);

        // Para DEVICE_ABUSE restaura apenas o dispositivo para nao penalizar outros clientes em CGNAT
        if (row.category !== 'DEVICE_ABUSE' && row.ipAddress && row.ipAddress !== 'unknown') {
          const ipKey = `IP:${row.ipAddress}`;
          const prevIp = activeBans.get(ipKey);
          if (!prevIp || expMs > prevIp.expiresAt) {
            activeBans.set(ipKey, {
              key: ipKey,
              type: 'IP',
              reason,
              createdAt: Number.isFinite(createdMs) ? createdMs : now,
              expiresAt: expMs,
            });
          }
        }
        if (row.deviceId) {
          const devKey = `DEVICE:${row.deviceId}`;
          const prevDev = activeBans.get(devKey);
          if (!prevDev || expMs > prevDev.expiresAt) {
            activeBans.set(devKey, {
              key: devKey,
              type: 'DEVICE',
              reason,
              createdAt: Number.isFinite(createdMs) ? createdMs : now,
              expiresAt: expMs,
            });
          }
        }
      }
      bansHydrated = true;
    } catch {
      // Tenta novamente em requisicao futura se o banco estiver subindo
    } finally {
      bansHydratingPromise = null;
    }
  })();

  return bansHydratingPromise;
}

export function invalidateSecurityConfigCache(): void {
  cachedConfig.fetchedAt = 0;
}

function getClientIp(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.ip || 'unknown';
}

function getDeviceId(req: Request): string {
  return String(req.headers['x-device-unique-id'] || '').trim().slice(0, 120);
}

function extractUserFromToken(req: Request): { id: string; role?: string } | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  try {
    const decoded = jwt.decode(auth.slice(7)) as { id?: string; role?: string } | null;
    if (decoded && typeof decoded.id === 'string' && decoded.id.length > 0) {
      return { id: decoded.id, role: decoded.role };
    }
  } catch {
    // ignore malformed token
  }
  return null;
}

async function ensureSecurityTable(): Promise<void> {
  if (tableInitialized) return;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "SecurityIncident" (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "severity" VARCHAR(20) NOT NULL DEFAULT 'HIGH',
        "category" VARCHAR(60) NOT NULL,
        "ipAddress" VARCHAR(64),
        "deviceId" VARCHAR(140),
        "userId" VARCHAR(80),
        "path" VARCHAR(255),
        "details" TEXT,
        "blockedUntil" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    tableInitialized = true;
  } catch {
    // Mantém funcionamento em memória se o banco estiver ocupado
  }
}

async function recordIncident(params: {
  severity: 'MEDIUM' | 'HIGH' | 'CRITICAL';
  category: string;
  ipAddress?: string;
  deviceId?: string;
  userId?: string;
  path?: string;
  details: string;
  blockedUntil?: Date;
  notifyAdmin?: boolean;
}): Promise<void> {
  try {
    await ensureSecurityTable();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "SecurityIncident" ("severity", "category", "ipAddress", "deviceId", "userId", "path", "details", "blockedUntil")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      params.severity,
      params.category.slice(0, 60),
      (params.ipAddress || '').slice(0, 64) || null,
      (params.deviceId || '').slice(0, 140) || null,
      (params.userId || '').slice(0, 80) || null,
      (params.path || '').slice(0, 255) || null,
      params.details.slice(0, 1000),
      params.blockedUntil || null
    );
  } catch {
    // Falha silenciosa para nunca derrubar requisição
  }

  if (params.notifyAdmin) {
    const alertKey = `${params.category}:${params.ipAddress || params.deviceId || 'global'}`;
    const lastAlert = recentAlertTimestamps.get(alertKey) || 0;
    // Evita spam de notificações (no máximo 1 push a cada 10 minutos por origem)
    if (Date.now() - lastAlert > 10 * 60 * 1000) {
      recentAlertTimestamps.set(alertKey, Date.now());
      sendAdminWebPush({
        title: `🛡️ Alerta de Segurança: ${params.category}`,
        body: params.details.slice(0, 180),
        route: '/settings',
        tag: `nobai-sec-${params.category.toLowerCase()}`,
        urgent: true,
      }).catch(() => {});
    }
  }
}

export function banEntity(
  type: 'IP' | 'DEVICE' | 'USER',
  identifier: string,
  durationMs: number,
  reason: string
): void {
  if (!identifier || identifier === 'unknown') return;
  const key = `${type}:${identifier}`;
  const now = Date.now();
  activeBans.set(key, {
    key,
    type,
    reason,
    createdAt: now,
    expiresAt: now + durationMs,
  });
}

function checkActiveBan(ip: string, deviceId: string, userId?: string): BanRecord | null {
  const now = Date.now();
  const keysToCheck = [
    ip ? `IP:${ip}` : '',
    deviceId ? `DEVICE:${deviceId}` : '',
    userId ? `USER:${userId}` : '',
  ].filter(Boolean);

  for (const k of keysToCheck) {
    const ban = activeBans.get(k);
    if (ban) {
      if (ban.expiresAt > now) {
        return ban;
      }
      activeBans.delete(k);
    }
  }
  return null;
}

async function getSecurityConfig(): Promise<SecurityConfigState> {
  const now = Date.now();
  if (now - cachedConfig.fetchedAt < 3000) {
    return cachedConfig;
  }

  try {
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT
        COALESCE("emergencyLockdown", false) AS "emergencyLockdown",
        COALESCE("lockdownMessage", '') AS "lockdownMessage",
        COALESCE("minPassengerVersionCode", 1) AS "minPassengerVersionCode",
        COALESCE("minDriverVersionCode", 1) AS "minDriverVersionCode",
        COALESCE("autoShieldEnabled", true) AS "autoShieldEnabled"
       FROM "SystemConfig"
       LIMIT 1`
    );

    if (rows && rows[0]) {
      cachedConfig = {
        emergencyLockdown: Boolean(rows[0].emergencyLockdown),
        lockdownMessage:
          String(rows[0].lockdownMessage || '').trim() || cachedConfig.lockdownMessage,
        minPassengerVersionCode: Math.max(1, Number(rows[0].minPassengerVersionCode) || 1),
        minDriverVersionCode: Math.max(1, Number(rows[0].minDriverVersionCode) || 1),
        autoShieldEnabled: rows[0].autoShieldEnabled !== false,
        fetchedAt: now,
      };
    } else {
      cachedConfig.fetchedAt = now;
    }
  } catch {
    cachedConfig.fetchedAt = now;
  }

  return cachedConfig;
}

// Rotas permitidas mesmo durante o Modo Pânico (Encerramento Seguro sem prejuízo)
function isAllowedDuringLockdown(req: Request): boolean {
  const p = req.path;
  if (req.method === 'OPTIONS') return true;
  if (p === '/health' || p === '/api/health' || p === '/api/system/public-status') return true;
  if (p.startsWith('/api/webhooks') || p.startsWith('/api/payments')) return true;
  if (p.startsWith('/api/admin')) return true;
  if (p.startsWith('/track/')) return true;

  // Corridas já em andamento: permite acompanhar, iniciar, finalizar, cancelar, pagar e avaliar
  if (p === '/api/rides/active') return true;
  if (p === '/api/rides/cancel' || p === '/api/rides/rate') return true;
  if (/^\/api\/rides\/[^/]+\/(arrived|start|finish|payment-status|chat(\/audio)?)$/.test(p)) {
    return true;
  }

  // Entregas/pedidos de lojas já existentes: permite concluir e acompanhar
  if (p === '/api/marketplace/orders/my') return true;
  if (/^\/api\/marketplace\/orders\/[^/]+(\/(payment-status|confirm-payment|cancel|rate))?$/.test(p)) {
    return true;
  }
  if (p.startsWith('/api/marketplace/merchant/orders/') || p.startsWith('/api/marketplace/merchant/stores/')) {
    if (req.method === 'GET' || p.includes('/orders/')) return true;
  }

  // Perfis e atualização de GPS de motoristas em corrida ativa
  if (p === '/api/passengers/profile' || p === '/api/drivers/profile' || p === '/api/drivers/location') {
    return true;
  }

  return false;
}

// Detecta tentativas óbvias de varredura de vulnerabilidades ou injeção
function detectMaliciousProbe(req: Request): string | null {
  const fullUrl = `${req.path} ${req.originalUrl || ''}`.toLowerCase();
  const suspiciousPaths = [
    '/.env',
    '/.git',
    '/wp-admin',
    '/wp-login',
    '/phpmyadmin',
    '/actuator',
    '/etc/passwd',
    '/cgi-bin',
    '/shell',
    '/vendor/phpunit',
  ];
  for (const probe of suspiciousPaths) {
    if (fullUrl.includes(probe)) {
      return `Sonda de arquivo/painel sensível (${probe})`;
    }
  }

  // Inspeciona SQLi / XSS gritante apenas na URL ou campos de autenticação
  if (/(\bunion\b\s+\bselect\b|\bdrop\b\s+\btable\b|<script\b|javascript:|%2e%2e%2f)/i.test(fullUrl)) {
    return 'Tentativa de injeção maliciosa na URL';
  }

  return null;
}

export async function securityShieldMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const ip = getClientIp(req);
  const deviceId = getDeviceId(req);
  const tokenUser = extractUserFromToken(req);
  const requestPath = (String(req.originalUrl || req.path || '').split('?')[0] || '').replace(/\/+$/, '') || '/';
  const config = await getSecurityConfig();

  // 1. Verifica se o IP, dispositivo ou usuário já está sob banimento cirúrgico
  if (config.autoShieldEnabled && !req.path.startsWith('/api/webhooks') && !req.path.startsWith('/api/payments')) {
    await hydrateActiveBansFromDb();
    const existingBan = checkActiveBan(ip, deviceId, tokenUser?.id);
    if (existingBan) {
      res.status(403).json({
        error: 'Acesso temporariamente bloqueado pelo sistema de segurança Nô Bai 245.',
        code: 'SECURITY_SHIELD_BLOCKED',
      });
      return;
    }

    // 2. Bloqueio instantâneo de sondas de invasão (sem afetar usuários legítimos em CGNAT)
    const probeReason = detectMaliciousProbe(req);
    if (probeReason) {
      const banMs = 24 * 60 * 60 * 1000; // 24 horas
      banEntity('IP', ip, banMs, probeReason);
      if (deviceId) banEntity('DEVICE', deviceId, banMs, probeReason);

      recordIncident({
        severity: 'CRITICAL',
        category: 'EXPLOIT_PROBE',
        ipAddress: ip,
        deviceId,
        userId: tokenUser?.id,
        path: req.path,
        details: `${probeReason} bloqueada automaticamente.`,
        blockedUntil: new Date(Date.now() + banMs),
        notifyAdmin: true,
      }).catch(() => {});

      res.status(403).json({ error: 'Acesso negado.', code: 'SECURITY_SHIELD_BLOCKED' });
      return;
    }
  }

  // 3. Trava de versão mínima oficial (apenas quando o app envia x-version-code)
  const rawVersion = req.headers['x-version-code'];
  const appPackage = String(req.headers['x-app-package'] || '').toLowerCase();
  if (rawVersion !== undefined && !isAllowedDuringLockdown(req)) {
    const versionCode = Number(rawVersion);
    if (Number.isFinite(versionCode) && versionCode > 0) {
      const isDriverApp = appPackage.includes('driver') || appPackage.includes('motorista') || tokenUser?.role === 'DRIVER';
      const minRequired = isDriverApp ? config.minDriverVersionCode : config.minPassengerVersionCode;
      if (versionCode < minRequired) {
        res.status(426).json({
          error: 'Atualize o aplicativo Nô Bai 245 na loja oficial para continuar usando com segurança.',
          code: 'APP_UPDATE_REQUIRED',
          minVersionCode: minRequired,
        });
        return;
      }
    }
  }

  // 4. MODO PÂNICO INTELIGENTE (ENCERRAMENTO SEGURO SEM PREJUÍZO)
  if (config.emergencyLockdown && !isAllowedDuringLockdown(req)) {
    res.status(503).json({
      error: config.lockdownMessage,
      code: 'EMERGENCY_LOCKDOWN',
      lockdown: true,
    });
    return;
  }

  // 5. Monitoramento pós-resposta (força bruta no Admin e abuso apenas em rotas de autenticação/OTP)
  if (config.autoShieldEnabled) {
    const authBruteForcePaths = new Set([
      '/api/passengers/login',
      '/api/passengers/verify-otp',
      '/api/passengers/request-otp',
      '/api/passengers/forgot-password',
      '/api/drivers/login',
      '/api/drivers/forgot-password',
      '/api/drivers/reset-password',
      '/api/b2b/login',
    ]);

    res.on('finish', () => {
      const status = res.statusCode;

      // Força bruta no login administrativo -> bane IP por 2 horas após 5 falhas
      if (requestPath === '/api/admin/login' && (status === 401 || status === 403)) {
        const key = `admin-fail:${ip}`;
        const now = Date.now();
        const entry = adminLoginFailures.get(key);
        if (!entry || now - entry.firstAt > 15 * 60 * 1000) {
          adminLoginFailures.set(key, { count: 1, firstAt: now });
        } else {
          entry.count += 1;
          if (entry.count >= 5) {
            const banMs = 2 * 60 * 60 * 1000;
            banEntity('IP', ip, banMs, 'Força bruta no login Admin (5+ falhas)');
            adminLoginFailures.delete(key);
            recordIncident({
              severity: 'CRITICAL',
              category: 'ADMIN_BRUTE_FORCE',
              ipAddress: ip,
              deviceId,
              path: requestPath,
              details: `IP ${ip} banido por 2h após 5 tentativas inválidas no login Admin.`,
              blockedUntil: new Date(Date.now() + banMs),
              notifyAdmin: true,
            }).catch(() => {});
          }
        }
      }

      // Abuso por dispositivo SOMENTE em falhas de login/OTP (nunca por polling, token expirado ou rate limit)
      if (deviceId && authBruteForcePaths.has(requestPath) && (status === 401 || status === 403)) {
        const dKey = `dev-abuse:${deviceId}`;
        const now = Date.now();
        const dEntry = deviceAbuseCounter.get(dKey);
        if (!dEntry || now - dEntry.firstAt > 5 * 60 * 1000) {
          deviceAbuseCounter.set(dKey, { count: 1, firstAt: now });
        } else {
          dEntry.count += 1;
          if (dEntry.count >= 15) {
            const banMs = 10 * 60 * 1000;
            banEntity('DEVICE', deviceId, banMs, 'Tentativas excessivas de autenticação/OTP');
            deviceAbuseCounter.delete(dKey);
            recordIncident({
              severity: 'HIGH',
              category: 'DEVICE_ABUSE',
              ipAddress: ip,
              deviceId,
              userId: tokenUser?.id,
              path: requestPath,
              details: `Dispositivo ${deviceId} isolado por 10 min após 15+ falhas de autenticação/OTP.`,
              blockedUntil: new Date(Date.now() + banMs),
              notifyAdmin: true,
            }).catch(() => {});
          }
        }
      }
    });
  }

  next();
}

export async function publicSystemStatusHandler(_req: Request, res: Response): Promise<void> {
  const cfg = await getSecurityConfig();
  res.status(200).json({
    maintenance: cfg.emergencyLockdown,
    message: cfg.emergencyLockdown ? cfg.lockdownMessage : 'Operacional',
    minPassengerVersionCode: cfg.minPassengerVersionCode,
    minDriverVersionCode: cfg.minDriverVersionCode,
    country: 'Guiné-Bissau',
  });
}

export async function getSecurityStatusReport(): Promise<{
  config: SecurityConfigState;
  activeBans: BanRecord[];
  recentIncidents: any[];
}> {
  const config = await getSecurityConfig();
  await hydrateActiveBansFromDb();
  const now = Date.now();
  const validBans: BanRecord[] = [];
  for (const [k, v] of activeBans.entries()) {
    if (v.expiresAt > now) {
      validBans.push(v);
    } else {
      activeBans.delete(k);
    }
  }

  let recentIncidents: any[] = [];
  try {
    await ensureSecurityTable();
    recentIncidents = await prisma.$queryRawUnsafe<any[]>(
      `SELECT "id", "severity", "category", "ipAddress", "deviceId", "userId", "path", "details", "blockedUntil", "createdAt"
       FROM "SecurityIncident"
       ORDER BY "createdAt" DESC
       LIMIT 30`
    );
  } catch {
    recentIncidents = [];
  }

  return { config, activeBans: validBans, recentIncidents };
}

export async function setEmergencyLockdown(params: {
  enabled: boolean;
  message?: string;
  adminId?: string;
}): Promise<SecurityConfigState> {
  const msg =
    String(params.message || '').trim() ||
    'O Nô Bai 245 está em manutenção preventiva de segurança. Corridas em andamento continuam normalmente. Voltamos em instantes.';

  await prisma.$executeRawUnsafe(
    `UPDATE "SystemConfig"
     SET "emergencyLockdown" = $1,
         "lockdownMessage" = $2,
         "updatedAt" = NOW()`,
    Boolean(params.enabled),
    msg
  );

  invalidateSecurityConfigCache();

  await recordIncident({
    severity: params.enabled ? 'CRITICAL' : 'MEDIUM',
    category: params.enabled ? 'PANIC_MODE_ON' : 'PANIC_MODE_OFF',
    userId: params.adminId,
    path: '/api/admin/security/panic-mode',
    details: params.enabled
      ? 'Modo Pânico ATIVADO: novos logins, corridas e pedidos bloqueados; corridas em curso preservadas.'
      : 'Modo Pânico DESATIVADO: operação normal restabelecida.',
    notifyAdmin: true,
  });

  return getSecurityConfig();
}

export function unbanEntity(keyOrIdentifier: string): number {
  let removed = 0;
  const clearedIps: string[] = [];
  const clearedDevices: string[] = [];
  for (const k of Array.from(activeBans.keys())) {
    if (k === keyOrIdentifier || k.endsWith(`:${keyOrIdentifier}`)) {
      activeBans.delete(k);
      removed += 1;
      if (k.startsWith('IP:')) clearedIps.push(k.slice(3));
      else if (k.startsWith('DEVICE:')) clearedDevices.push(k.slice(7));
    }
  }
  if (clearedIps.length > 0) {
    const ipPlaceholders = clearedIps.map((_, idx) => `$${idx + 1}`).join(', ');
    prisma.$executeRawUnsafe(
      `UPDATE "SecurityIncident"
       SET "blockedUntil" = NULL
       WHERE "blockedUntil" > NOW()
         AND "category" <> 'DEVICE_ABUSE'
         AND "ipAddress" IN (${ipPlaceholders})`,
      ...clearedIps
    ).catch(() => {});
  }
  if (clearedDevices.length > 0) {
    const devPlaceholders = clearedDevices.map((_, idx) => `$${idx + 1}`).join(', ');
    prisma.$executeRawUnsafe(
      `UPDATE "SecurityIncident"
       SET "blockedUntil" = NULL
       WHERE "blockedUntil" > NOW()
         AND "deviceId" IN (${devPlaceholders})`,
      ...clearedDevices
    ).catch(() => {});
  }
  return removed;
}
