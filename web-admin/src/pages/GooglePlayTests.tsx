import React, { useEffect, useState, useMemo } from 'react';
import {
  Smartphone,
  Car,
  Users,
  CheckCircle2,
  Clock,
  RefreshCw,
  Download,
  Search,
  Calendar,
  Award,
  AlertCircle,
} from 'lucide-react';
import { getGooglePlayTestingReport } from '../services/api';
import type { GooglePlayTestingReport, GooglePlayAppMetrics } from '../services/api';

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-PT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function GooglePlayTests() {
  const [targetTesters, setTargetTesters] = useState<12 | 20>(12);
  const [report, setReport] = useState<GooglePlayTestingReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedApp, setSelectedApp] = useState<'DRIVER' | 'PASSENGER'>('DRIVER');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLETED_14D' | 'IN_PROGRESS' | 'TODAY'>('ALL');

  const fetchReport = async (target = targetTesters) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getGooglePlayTestingReport(target);
      setReport(data);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Não foi possível carregar os dados de testes Google Play.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(targetTesters);
  }, [targetTesters]);

  const activeMetrics: GooglePlayAppMetrics | null = useMemo(() => {
    if (!report) return null;
    return selectedApp === 'DRIVER' ? report.driver : report.passenger;
  }, [report, selectedApp]);

  const filteredTesters = useMemo(() => {
    if (!activeMetrics) return [];
    const q = searchTerm.trim().toLowerCase();
    return activeMetrics.testers.filter((t) => {
      if (statusFilter === 'COMPLETED_14D' && !t.completed14Days) return false;
      if (statusFilter === 'IN_PROGRESS' && t.completed14Days) return false;
      if (statusFilter === 'TODAY' && !t.activeToday) return false;
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q) ||
        t.secondaryInfo.toLowerCase().includes(q)
      );
    });
  }, [activeMetrics, searchTerm, statusFilter]);

  const handleExportCsv = () => {
    if (!report) return;
    const rows: string[][] = [
      [
        'Aplicativo',
        'Nome Completo',
        'Telefone',
        'Detalhe',
        'Status Conta',
        'Dias Ativos (Ultimos 14d)',
        'Dias Ativos (Total)',
        'Maior Sequencia (Dias)',
        'Meta 14 Dias Concluida',
        'Ativo Hoje',
        'Total Sessoes',
        'Plataforma',
        'Versao App',
        'Idioma',
        'Primeiro Acesso',
        'Ultimo Acesso',
      ],
    ];

    const appendGroup = (label: string, m: GooglePlayAppMetrics) => {
      for (const t of m.testers) {
        rows.push([
          label,
          t.fullName,
          t.phone,
          t.secondaryInfo,
          t.accountStatus,
          String(t.activeDaysLast14),
          String(t.activeDaysTotal),
          String(t.consecutiveStreakDays),
          t.completed14Days ? 'SIM' : 'NAO',
          t.activeToday ? 'SIM' : 'NAO',
          String(t.totalCheckIns),
          t.lastPlatform,
          t.lastAppVersion,
          t.lastLocale,
          formatDateTime(t.firstSeenAt),
          formatDateTime(t.lastSeenAt),
        ]);
      }
    };

    appendGroup('APP MOTORISTA', report.driver);
    appendGroup('APP PASSAGEIRO', report.passenger);

    const csvContent =
      '\uFEFF' +
      rows
        .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(';'))
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `relatorio-testes-google-play-${report.todayDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderAppSummaryCard = (
    title: string,
    subtitle: string,
    metrics: GooglePlayAppMetrics,
    accentColor: string,
    accentBg: string,
    icon: React.ReactNode,
    isSelected: boolean,
    onSelect: () => void
  ) => {
    const maxDayCount = Math.max(targetTesters, ...metrics.dailySeries.map((d) => d.activeTesters), 1);

    return (
      <div
        onClick={onSelect}
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          padding: '22px',
          border: isSelected ? `2px solid ${accentColor}` : '1px solid #e2e8f0',
          boxShadow: isSelected
            ? '0 12px 28px rgba(15, 23, 42, 0.08)'
            : '0 4px 14px rgba(15, 23, 42, 0.03)',
          cursor: 'pointer',
          transition: 'all 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '12px',
                backgroundColor: accentBg,
                color: accentColor,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {icon}
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>{title}</h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>{subtitle}</p>
            </div>
          </div>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 10px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 700,
              backgroundColor: metrics.goalTestersReached ? '#dcfce7' : '#fef3c7',
              color: metrics.goalTestersReached ? '#166534' : '#92400e',
            }}
          >
            {metrics.goalTestersReached ? <CheckCircle2 size={14} /> : <Clock size={14} />}
            {metrics.goalTestersReached
              ? `Meta ${targetTesters} Testadores Atingida`
              : `Faltam ${Math.max(0, targetTesters - metrics.uniqueTestersLast14Days)} testadores`}
          </span>
        </div>

        {/* Barra de progresso principal */}
        <div style={{ marginTop: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', fontSize: '13px' }}>
            <span style={{ fontWeight: 600, color: '#334155' }}>
              Testadores Únicos (Últimos 14 dias):{' '}
              <strong style={{ color: accentColor, fontSize: '16px' }}>{metrics.uniqueTestersLast14Days}</strong> /{' '}
              {targetTesters}
            </span>
            <span style={{ fontWeight: 700, color: accentColor }}>{metrics.progressPercent}%</span>
          </div>
          <div
            style={{
              width: '100%',
              height: '10px',
              backgroundColor: '#f1f5f9',
              borderRadius: '999px',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${metrics.progressPercent}%`,
                height: '100%',
                backgroundColor: accentColor,
                borderRadius: '999px',
                transition: 'width 0.35s ease',
              }}
            />
          </div>
        </div>

        {/* Grade de indicadores */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '10px',
            marginTop: '18px',
          }}
        >
          <div style={{ backgroundColor: '#f8fafc', padding: '10px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>ATIVOS HOJE</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>
              {metrics.todayActiveTesters}
            </div>
          </div>

          <div style={{ backgroundColor: '#f8fafc', padding: '10px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>14 DIAS COMPLETOS</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#059669', marginTop: '2px' }}>
              {metrics.testersCompleted14Days}
            </div>
          </div>

          <div style={{ backgroundColor: '#f8fafc', padding: '10px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>DIAS NA META</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#0284c7', marginTop: '2px' }}>
              {metrics.daysMeetingDailyTarget}/14
            </div>
          </div>

          <div style={{ backgroundColor: '#f8fafc', padding: '10px', borderRadius: '10px' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>CONTAS NA BASE</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#475569', marginTop: '2px' }}>
              {metrics.registeredAccountsTotal}
            </div>
          </div>
        </div>

        {/* Gráfico de barras dos últimos 14 dias */}
        <div style={{ marginTop: '18px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px',
              fontSize: '11px',
              color: '#64748b',
              fontWeight: 600,
            }}
          >
            <span>TESTADORES ÚNICOS POR DIA (ÚLTIMOS 14 DIAS)</span>
            <span>Sessões totais: {metrics.totalSessions}</span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(14, 1fr)',
              gap: '4px',
              alignItems: 'end',
              height: '74px',
              padding: '8px 6px 4px',
              backgroundColor: '#f8fafc',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
            }}
          >
            {metrics.dailySeries.map((day) => {
              const barPct = Math.max(8, Math.round((day.activeTesters / maxDayCount) * 100));
              return (
                <div
                  key={day.date}
                  title={`${formatShortDate(day.date)}: ${day.activeTesters} testador(es), ${day.sessions} acessos`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    height: '100%',
                    justifyContent: 'flex-end',
                    gap: '3px',
                  }}
                >
                  <span style={{ fontSize: '9px', fontWeight: 700, color: '#334155' }}>
                    {day.activeTesters > 0 ? day.activeTesters : ''}
                  </span>
                  <div
                    style={{
                      width: '100%',
                      height: `${day.activeTesters > 0 ? barPct : 6}%`,
                      backgroundColor: day.meetsDailyTarget
                        ? '#10b981'
                        : day.activeTesters > 0
                        ? accentColor
                        : '#cbd5e1',
                      borderRadius: '4px 4px 2px 2px',
                    }}
                  />
                  <span style={{ fontSize: '8px', color: '#64748b' }}>{day.date.slice(8, 10)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Cabeçalho */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Smartphone size={24} color="#059669" />
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>
              Testes Fechados Google Play
            </h1>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
            Acompanhamento separado de testadores e dias contínuos do <strong>App Motorista</strong> e{' '}
            <strong>App Passageiro</strong> para liberação de produção no Google Play Console.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          {/* Seletor de Meta Google Play (12 ou 20 testadores) */}
          <div
            style={{
              display: 'inline-flex',
              backgroundColor: '#f1f5f9',
              padding: '4px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
            }}
          >
            <button
              type="button"
              onClick={() => setTargetTesters(12)}
              style={{
                padding: '7px 12px',
                borderRadius: '7px',
                border: 'none',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                backgroundColor: targetTesters === 12 ? '#059669' : 'transparent',
                color: targetTesters === 12 ? '#ffffff' : '#475569',
              }}
            >
              Meta: 12 Testadores / 14d
            </button>
            <button
              type="button"
              onClick={() => setTargetTesters(20)}
              style={{
                padding: '7px 12px',
                borderRadius: '7px',
                border: 'none',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                backgroundColor: targetTesters === 20 ? '#059669' : 'transparent',
                color: targetTesters === 20 ? '#ffffff' : '#475569',
              }}
            >
              Meta: 20 Testadores / 14d
            </button>
          </div>

          <button
            type="button"
            onClick={() => fetchReport(targetTesters)}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#0f172a',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={15} />
            {loading ? 'Atualizando...' : 'Atualizar'}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!report}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: '#0f172a',
              color: '#ffffff',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Download size={15} />
            Exportar CSV
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            padding: '14px 18px',
            borderRadius: '12px',
            marginBottom: '20px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading && !report ? (
        <div style={{ padding: '60px 20px', textAlign: 'center', color: '#64748b' }}>
          Carregando telemetria de testes dos aplicativos...
        </div>
      ) : (
        report && (
          <>
            {/* Cards Lado a Lado: Motoristas à parte vs Passageiros à parte */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(430px, 1fr))',
                gap: '20px',
                marginBottom: '26px',
              }}
            >
              {renderAppSummaryCard(
                'App Motorista (NÔ BAI Driver)',
                'Contagem independente de motoristas testadores',
                report.driver,
                '#059669',
                '#dcfce7',
                <Car size={24} />,
                selectedApp === 'DRIVER',
                () => setSelectedApp('DRIVER')
              )}

              {renderAppSummaryCard(
                'App Passageiro (NÔ BAI Passageiro)',
                'Contagem independente de passageiros testadores',
                report.passenger,
                '#0284c7',
                '#e0f2fe',
                <Users size={24} />,
                selectedApp === 'PASSENGER',
                () => setSelectedApp('PASSENGER')
              )}
            </div>

            {/* Tabela Detalhada de Testadores por Aplicativo */}
            {activeMetrics && (
              <div
                style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '16px',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 4px 14px rgba(15, 23, 42, 0.03)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '18px 22px',
                    borderBottom: '1px solid #e2e8f0',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedApp('DRIVER')}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 14px',
                        borderRadius: '9px',
                        border: 'none',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        backgroundColor: selectedApp === 'DRIVER' ? '#059669' : '#f1f5f9',
                        color: selectedApp === 'DRIVER' ? '#ffffff' : '#475569',
                      }}
                    >
                      <Car size={15} />
                      Motoristas Testadores ({report.driver.uniqueTestersTotal})
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedApp('PASSENGER')}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 14px',
                        borderRadius: '9px',
                        border: 'none',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        backgroundColor: selectedApp === 'PASSENGER' ? '#0284c7' : '#f1f5f9',
                        color: selectedApp === 'PASSENGER' ? '#ffffff' : '#475569',
                      }}
                    >
                      <Users size={15} />
                      Passageiros Testadores ({report.passenger.uniqueTestersTotal})
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                    <div style={{ position: 'relative' }}>
                      <Search
                        size={15}
                        color="#94a3b8"
                        style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }}
                      />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Buscar nome ou telefone..."
                        style={{
                          padding: '8px 12px 8px 32px',
                          borderRadius: '9px',
                          border: '1px solid #cbd5e1',
                          fontSize: '13px',
                          width: '220px',
                        }}
                      />
                    </div>

                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as any)}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '9px',
                        border: '1px solid #cbd5e1',
                        fontSize: '13px',
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <option value="ALL">Todos os Testadores</option>
                      <option value="TODAY">Ativos Hoje</option>
                      <option value="COMPLETED_14D">14 Dias Concluídos</option>
                      <option value="IN_PROGRESS">Em Progresso (&lt; 14 dias)</option>
                    </select>
                  </div>
                </div>

                {filteredTesters.length === 0 ? (
                  <div style={{ padding: '42px 20px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
                    Nenhum testador encontrado para este filtro neste aplicativo ainda. Assim que um{' '}
                    {selectedApp === 'DRIVER' ? 'motorista' : 'passageiro'} abrir o app autenticado, ele aparecerá aqui
                    automaticamente.
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                          <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 700 }}>Testador</th>
                          <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 700 }}>Dias (14d)</th>
                          <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 700 }}>
                            Presença Diária (Últimos 14 dias)
                          </th>
                          <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 700 }}>Sessões</th>
                          <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 700 }}>Dispositivo / App</th>
                          <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 700 }}>Último Acesso</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTesters.map((tester) => {
                          const activeSet = new Set(tester.activeDates14d);
                          return (
                            <tr key={tester.userId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '12px 16px' }}>
                                <div style={{ fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span>{tester.fullName}</span>
                                  {tester.activeToday && (
                                    <span
                                      style={{
                                        fontSize: '10px',
                                        fontWeight: 700,
                                        padding: '2px 6px',
                                        borderRadius: '999px',
                                        backgroundColor: '#dcfce7',
                                        color: '#166534',
                                      }}
                                    >
                                      HOJE
                                    </span>
                                  )}
                                  {tester.completed14Days && (
                                    <span
                                      title="Completou 14 dias de teste"
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '3px',
                                        fontSize: '10px',
                                        fontWeight: 700,
                                        padding: '2px 6px',
                                        borderRadius: '999px',
                                        backgroundColor: '#fef3c7',
                                        color: '#92400e',
                                      }}
                                    >
                                      <Award size={11} /> 14d OK
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                                  {tester.phone} • {tester.secondaryInfo}
                                </div>
                              </td>

                              <td style={{ padding: '12px 16px' }}>
                                <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '14px' }}>
                                  {tester.activeDaysLast14} / 14 dias
                                </div>
                                <div style={{ fontSize: '11px', color: '#64748b' }}>
                                  Sequência máx: {tester.consecutiveStreakDays}d
                                </div>
                              </td>

                              <td style={{ padding: '12px 16px' }}>
                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                  {report.windowDates.map((dStr) => {
                                    const active = activeSet.has(dStr);
                                    return (
                                      <span
                                        key={dStr}
                                        title={`${formatShortDate(dStr)}: ${active ? 'Testou' : 'Sem acesso'}`}
                                        style={{
                                          width: '14px',
                                          height: '14px',
                                          borderRadius: '4px',
                                          backgroundColor: active
                                            ? selectedApp === 'DRIVER'
                                              ? '#10b981'
                                              : '#0ea5e9'
                                            : '#e2e8f0',
                                          display: 'inline-block',
                                        }}
                                      />
                                    );
                                  })}
                                </div>
                              </td>

                              <td style={{ padding: '12px 16px', fontWeight: 700, color: '#334155' }}>
                                {tester.totalCheckIns}
                              </td>

                              <td style={{ padding: '12px 16px' }}>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '2px 7px',
                                    borderRadius: '6px',
                                    backgroundColor: '#f1f5f9',
                                    color: '#334155',
                                    fontSize: '11px',
                                    fontWeight: 600,
                                    textTransform: 'uppercase',
                                  }}
                                >
                                  {tester.lastPlatform} • v{tester.lastAppVersion} ({tester.lastLocale})
                                </span>
                              </td>

                              <td style={{ padding: '12px 16px', color: '#475569', fontSize: '12px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                  <Calendar size={13} color="#94a3b8" />
                                  <span>{formatDateTime(tester.lastSeenAt)}</span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}
