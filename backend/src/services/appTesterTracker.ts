import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/prisma';

export type TesterAppType = 'DRIVER' | 'PASSENGER';

interface RecordActivityInput {
  appType: TesterAppType;
  userId: string;
  platform?: string | null;
  appVersion?: string | null;
  locale?: string | null;
}

let tableEnsured = false;
let ensuringPromise: Promise<void> | null = null;
const recentCheckInCache = new Map<string, number>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos para evitar sobrecarga de escrita

function getTodayDateStr(): string {
  // Guiné-Bissau opera em UTC+0 (GMT)
  return new Date().toISOString().slice(0, 10);
}

function getLastNDates(days: number): string[] {
  const result: string[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    result.push(d.toISOString().slice(0, 10));
  }
  return result;
}

export async function ensureAppTesterTable(): Promise<void> {
  if (tableEnsured) return;
  if (ensuringPromise) return ensuringPromise;

  ensuringPromise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "AppTesterActivity" (
          "id" TEXT PRIMARY KEY,
          "appType" VARCHAR(20) NOT NULL,
          "userId" VARCHAR(64) NOT NULL,
          "activityDate" VARCHAR(10) NOT NULL,
          "platform" VARCHAR(30),
          "appVersion" VARCHAR(30),
          "locale" VARCHAR(20),
          "checkInCount" INTEGER NOT NULL DEFAULT 1,
          "firstSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "lastSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT "AppTesterActivity_app_user_date_key" UNIQUE ("appType", "userId", "activityDate")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "AppTesterActivity_app_date_idx"
        ON "AppTesterActivity" ("appType", "activityDate");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "AppTesterActivity_app_user_idx"
        ON "AppTesterActivity" ("appType", "userId");
      `);
      tableEnsured = true;
    } catch (err) {
      console.error('⚠️ [AppTesterTracker] Falha ao garantir tabela AppTesterActivity:', err);
    } finally {
      ensuringPromise = null;
    }
  })();

  return ensuringPromise;
}

export async function recordTesterActivity(input: RecordActivityInput): Promise<void> {
  try {
    if (!input.userId || (input.appType !== 'DRIVER' && input.appType !== 'PASSENGER')) return;
    await ensureAppTesterTable();

    const activityDate = getTodayDateStr();
    const id = crypto.randomUUID();
    const platform = input.platform ? String(input.platform).trim().slice(0, 28) : null;
    const appVersion = input.appVersion ? String(input.appVersion).trim().slice(0, 28) : null;
    const locale = input.locale ? String(input.locale).trim().slice(0, 18) : null;

    await prisma.$executeRawUnsafe(
      `
      INSERT INTO "AppTesterActivity" (
        "id", "appType", "userId", "activityDate", "platform", "appVersion", "locale", "checkInCount", "firstSeenAt", "lastSeenAt"
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, 1, NOW(), NOW())
      ON CONFLICT ("appType", "userId", "activityDate")
      DO UPDATE SET
        "checkInCount" = "AppTesterActivity"."checkInCount" + 1,
        "lastSeenAt" = NOW(),
        "platform" = COALESCE(EXCLUDED."platform", "AppTesterActivity"."platform"),
        "appVersion" = COALESCE(EXCLUDED."appVersion", "AppTesterActivity"."appVersion"),
        "locale" = COALESCE(EXCLUDED."locale", "AppTesterActivity"."locale");
      `,
      id,
      input.appType,
      String(input.userId),
      activityDate,
      platform,
      appVersion,
      locale
    );
  } catch {
    // Nunca interromper fluxo principal da API
  }
}

export function trackAuthenticatedTesterMiddleware(req: Request, _res: Response, next: NextFunction): void {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const decoded = jwt.decode(token) as { id?: string; role?: string } | null;
      if (decoded?.id && (decoded.role === 'DRIVER' || decoded.role === 'PASSENGER')) {
        const today = getTodayDateStr();
        const cacheKey = `${decoded.role}:${decoded.id}:${today}`;
        const now = Date.now();
        const lastRecorded = recentCheckInCache.get(cacheKey) || 0;

        if (now - lastRecorded > CACHE_TTL_MS) {
          recentCheckInCache.set(cacheKey, now);
          if (recentCheckInCache.size > 10000) {
            recentCheckInCache.clear();
          }
          const appType = decoded.role as TesterAppType;
          const userId = String(decoded.id);
          const headerPlatform = typeof req.headers['x-app-platform'] === 'string' ? req.headers['x-app-platform'] : null;
          const headerVersion = typeof req.headers['x-app-version'] === 'string' ? req.headers['x-app-version'] : null;
          const headerLocale = typeof req.headers['accept-language'] === 'string'
            ? req.headers['accept-language'].split(',')[0].trim()
            : null;

          setImmediate(() => {
            recordTesterActivity({
              appType,
              userId,
              platform: headerPlatform,
              appVersion: headerVersion,
              locale: headerLocale,
            }).catch(() => {});
          });
        }
      }
    }
  } catch {
    // Silencioso
  }
  next();
}

interface RawActivityRow {
  userId: string;
  activityDate: string;
  platform: string | null;
  appVersion: string | null;
  locale: string | null;
  checkInCount: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

function computeMaxConsecutiveStreak(sortedDates: string[]): number {
  if (sortedDates.length === 0) return 0;
  let maxStreak = 1;
  let currentStreak = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const prev = Date.parse(`${sortedDates[i - 1]}T00:00:00Z`);
    const curr = Date.parse(`${sortedDates[i]}T00:00:00Z`);
    const diffDays = Math.round((curr - prev) / (24 * 60 * 60 * 1000));
    if (diffDays === 1) {
      currentStreak += 1;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    } else if (diffDays > 1) {
      currentStreak = 1;
    }
  }
  return maxStreak;
}

export async function getGooglePlayTestingReport(targetTestersInput = 12) {
  await ensureAppTesterTable();

  const targetTesters = targetTestersInput === 20 ? 20 : 12;
  const targetDays = 14;
  const last14Dates = getLastNDates(targetDays);
  const last14Set = new Set(last14Dates);
  const todayStr = last14Dates[last14Dates.length - 1];

  const [rows, drivers, passengers] = await Promise.all([
    prisma.$queryRawUnsafe<RawActivityRow[]>(`
      SELECT
        "appType",
        "userId",
        "activityDate",
        "platform",
        "appVersion",
        "locale",
        "checkInCount",
        "firstSeenAt",
        "lastSeenAt"
      FROM "AppTesterActivity"
      ORDER BY "activityDate" ASC
    `) as Promise<Array<RawActivityRow & { appType: TesterAppType }>>,
    prisma.driver.findMany({
      select: {
        id: true,
        fullName: true,
        phone: true,
        vehiclePlate: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.passenger.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        status: true,
        createdAt: true,
      },
    }),
  ]);

  const driverMap = new Map(drivers.map((d) => [d.id, d]));
  const passengerMap = new Map(passengers.map((p) => [p.id, p]));

  function buildAppMetrics(appType: TesterAppType) {
    const appRows = rows.filter((r) => r.appType === appType);
    const byUser = new Map<
      string,
      {
        dates: Set<string>;
        dates14d: Set<string>;
        totalCheckIns: number;
        firstSeenAt: Date;
        lastSeenAt: Date;
        lastPlatform: string | null;
        lastAppVersion: string | null;
        lastLocale: string | null;
      }
    >();

    const byDate = new Map<string, { users: Set<string>; sessions: number }>();
    for (const d of last14Dates) {
      byDate.set(d, { users: new Set(), sessions: 0 });
    }

    let totalSessions = 0;

    for (const r of appRows) {
      const checkIns = Number(r.checkInCount || 1);
      totalSessions += checkIns;

      if (byDate.has(r.activityDate)) {
        const entry = byDate.get(r.activityDate)!;
        entry.users.add(r.userId);
        entry.sessions += checkIns;
      }

      let u = byUser.get(r.userId);
      if (!u) {
        u = {
          dates: new Set(),
          dates14d: new Set(),
          totalCheckIns: 0,
          firstSeenAt: new Date(r.firstSeenAt),
          lastSeenAt: new Date(r.lastSeenAt),
          lastPlatform: r.platform,
          lastAppVersion: r.appVersion,
          lastLocale: r.locale,
        };
        byUser.set(r.userId, u);
      }

      u.dates.add(r.activityDate);
      if (last14Set.has(r.activityDate)) {
        u.dates14d.add(r.activityDate);
      }
      u.totalCheckIns += checkIns;

      const fDate = new Date(r.firstSeenAt);
      const lDate = new Date(r.lastSeenAt);
      if (fDate < u.firstSeenAt) u.firstSeenAt = fDate;
      if (lDate >= u.lastSeenAt) {
        u.lastSeenAt = lDate;
        if (r.platform) u.lastPlatform = r.platform;
        if (r.appVersion) u.lastAppVersion = r.appVersion;
        if (r.locale) u.lastLocale = r.locale;
      }
    }

    const testersList = Array.from(byUser.entries())
      .map(([userId, info]) => {
        const sortedAllDates = Array.from(info.dates).sort();
        const activeDaysTotal = sortedAllDates.length;
        const activeDaysLast14 = info.dates14d.size;
        const consecutiveStreakDays = computeMaxConsecutiveStreak(sortedAllDates);

        if (appType === 'DRIVER') {
          const d = driverMap.get(userId);
          return {
            userId,
            fullName: d?.fullName || `Motorista (${userId.slice(0, 6)})`,
            phone: d?.phone || '—',
            secondaryInfo: d?.vehiclePlate ? `Placa: ${d.vehiclePlate}` : 'Sem placa',
            accountStatus: d?.status || 'UNKNOWN',
            activeDaysTotal,
            activeDaysLast14,
            consecutiveStreakDays,
            completed14Days: activeDaysLast14 >= targetDays || consecutiveStreakDays >= targetDays,
            activeToday: info.dates.has(todayStr),
            totalCheckIns: info.totalCheckIns,
            firstSeenAt: info.firstSeenAt.toISOString(),
            lastSeenAt: info.lastSeenAt.toISOString(),
            lastPlatform: info.lastPlatform || 'android',
            lastAppVersion: info.lastAppVersion || '1.0.0',
            lastLocale: info.lastLocale || 'pt',
            activeDates14d: last14Dates.filter((dStr) => info.dates14d.has(dStr)),
          };
        } else {
          const p = passengerMap.get(userId);
          return {
            userId,
            fullName: p?.fullName || `Passageiro (${userId.slice(0, 6)})`,
            phone: p?.phone || '—',
            secondaryInfo: p?.email || 'Sem e-mail',
            accountStatus: p?.status || 'UNKNOWN',
            activeDaysTotal,
            activeDaysLast14,
            consecutiveStreakDays,
            completed14Days: activeDaysLast14 >= targetDays || consecutiveStreakDays >= targetDays,
            activeToday: info.dates.has(todayStr),
            totalCheckIns: info.totalCheckIns,
            firstSeenAt: info.firstSeenAt.toISOString(),
            lastSeenAt: info.lastSeenAt.toISOString(),
            lastPlatform: info.lastPlatform || 'android',
            lastAppVersion: info.lastAppVersion || '1.0.0',
            lastLocale: info.lastLocale || 'pt',
            activeDates14d: last14Dates.filter((dStr) => info.dates14d.has(dStr)),
          };
        }
      })
      .sort((a, b) => {
        if (b.activeDaysLast14 !== a.activeDaysLast14) return b.activeDaysLast14 - a.activeDaysLast14;
        return b.lastSeenAt.localeCompare(a.lastSeenAt);
      });

    const uniqueTestersTotal = testersList.length;
    const uniqueTestersLast14Days = testersList.filter((t) => t.activeDaysLast14 > 0).length;
    const testersCompleted14Days = testersList.filter((t) => t.completed14Days).length;
    const testersWith7PlusDays = testersList.filter((t) => t.activeDaysLast14 >= 7).length;
    const todayActiveTesters = testersList.filter((t) => t.activeToday).length;

    const dailySeries = last14Dates.map((dateStr) => {
      const dayData = byDate.get(dateStr)!;
      const activeCount = dayData.users.size;
      return {
        date: dateStr,
        activeTesters: activeCount,
        sessions: dayData.sessions,
        meetsDailyTarget: activeCount >= targetTesters,
      };
    });

    const daysMeetingDailyTarget = dailySeries.filter((d) => d.meetsDailyTarget).length;
    const progressPercent = Math.min(100, Math.round((uniqueTestersLast14Days / targetTesters) * 100));

    return {
      appType,
      registeredAccountsTotal: appType === 'DRIVER' ? drivers.length : passengers.length,
      uniqueTestersTotal,
      uniqueTestersLast14Days,
      testersCompleted14Days,
      testersWith7PlusDays,
      todayActiveTesters,
      totalSessions,
      daysMeetingDailyTarget,
      progressPercent,
      goalTestersReached: uniqueTestersLast14Days >= targetTesters,
      goalFull14DaysReached: testersCompleted14Days >= targetTesters,
      dailySeries,
      testers: testersList,
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    todayDate: todayStr,
    windowDates: last14Dates,
    rules: {
      targetTesters,
      targetDays,
    },
    driver: buildAppMetrics('DRIVER'),
    passenger: buildAppMetrics('PASSENGER'),
  };
}
