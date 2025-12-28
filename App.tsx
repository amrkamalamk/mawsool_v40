
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { UnifiedDataPoint, GenesysCredentials, AgentPerformance, WrapUpData, BranchData, CallerData } from './types';
import { 
  GENESYS_ORG_DEFAULT, 
  GENESYS_REGION_DEFAULT, 
  MOS_THRESHOLD_DEFAULT, 
  POLLING_INTERVAL_MS,
  QUEUE_NAME_DEFAULT,
  DEFAULT_CLIENT_ID,
  DEFAULT_CLIENT_SECRET,
  DEFAULT_PROXY,
} from './constants';
import { fetchRealtimeMetrics, getQueueIdByName, clearToken } from './services/genesysService';
import { analyzeMOSPerformance } from './services/geminiService';
import MOSChart from './components/MOSChart';
import AgentPerformanceTable from './components/AgentPerformanceTable';
import UnifiedDashboardChart from './components/UnifiedDashboardChart';
import WrapUpChart from './components/WrapUpChart';
import BranchChart from './components/BranchChart';
import TopCallersChart from './components/TopCallersChart';
import AHTChart from './components/AHTChart';
import AgentsChart from './components/AgentsChart';
import PlannerTab from './components/PlannerTab';

type TabType = 'interval' | 'daily';
type SubTabType = 'summary' | 'charts' | 'agents' | 'wrapup' | 'branches' | 'topcallers' | 'planner' | 'aiforensics';

const SimpleMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const sections = content.split('\n');
  return (
    <div className="space-y-4 text-sm leading-relaxed overflow-hidden text-slate-100">
      {sections.map((line, i) => {
        if (line.startsWith('## ')) {
          return <h3 key={i} className="text-lg font-black text-indigo-300 mt-8 mb-4 uppercase tracking-widest border-b border-indigo-500/30 pb-2">{line.replace('## ', '')}</h3>;
        }
        if (line.startsWith('- ')) {
          const parts = line.replace('- ', '').split(/(\*\*.*?\*\*)/);
          return (
            <div key={i} className="flex gap-3 ml-2 text-slate-100">
              <span className="text-indigo-400 font-black">•</span>
              <span className="leading-normal">
                {parts.map((p, pi) => p.startsWith('**') ? <strong key={pi} className="font-bold text-white bg-white/10 px-1 rounded">{p.slice(2, -2)}</strong> : p)}
              </span>
            </div>
          );
        }
        if (!line.trim()) return null;
        const boldParts = line.split(/(\*\*.*?\*\*)/);
        return (
          <p key={i} className="leading-normal">
            {boldParts.map((p, pi) => p.startsWith('**') ? <strong key={pi} className="font-bold text-white bg-white/10 px-1 rounded">{p.slice(2, -2)}</strong> : p)}
          </p>
        );
      })}
    </div>
  );
};

const KPIBox = ({ label, value, icon, color, bg = "bg-white" }: { label: string, value: React.ReactNode, icon: string, color: string, bg?: string }) => (
  <div className={`${bg} p-4 md:p-5 rounded-2xl md:rounded-[2rem] border border-slate-200 shadow-sm flex flex-col items-center text-center transition-transform hover:scale-[1.02]`}>
    <div className={`w-8 h-8 md:w-10 md:h-10 rounded-xl md:rounded-2xl flex items-center justify-center mb-2 bg-slate-100`}>
      <i className={`fa-solid ${icon} ${color} text-xs md:text-sm`}></i>
    </div>
    <p className="text-[7px] md:text-[8px] font-black uppercase text-slate-600 mb-1 tracking-widest">{label}</p>
    <div className={`text-xs md:text-sm font-black tracking-tight truncate w-full ${color}`}>{value}</div>
  </div>
);

const App: React.FC = () => {
  const [creds, setCreds] = useState<GenesysCredentials | null>(null);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [actualRegion, setActualRegion] = useState<string | null>(null);
  const [unifiedHistory, setUnifiedHistory] = useState<UnifiedDataPoint[]>([]);
  const [agentStats, setAgentStats] = useState<AgentPerformance[]>([]);
  const [wrapUpData, setWrapUpData] = useState<WrapUpData[]>([]);
  const [branchData, setBranchData] = useState<BranchData[]>([]);
  const [topCallers, setTopCallers] = useState<CallerData[]>([]);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isConfigOpen, setIsConfigOpen] = useState(true);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('interval');
  const [activeSubTab, setActiveSubTab] = useState<SubTabType>('summary');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [dateTo, setDateTo] = useState(new Date().toISOString().split('T')[0]);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') setDeferredPrompt(null);
    }
  };

  const [formData, setFormData] = useState({
    clientId: DEFAULT_CLIENT_ID, clientSecret: DEFAULT_CLIENT_SECRET, orgName: GENESYS_ORG_DEFAULT,
    region: GENESYS_REGION_DEFAULT, queueName: QUEUE_NAME_DEFAULT, proxyUrl: DEFAULT_PROXY, threshold: MOS_THRESHOLD_DEFAULT,
  });

  const fetchData = useCallback(async () => {
    if (!creds || !activeQueueId || !actualRegion) return;
    setIsFetching(true);
    try {
      const metrics = await fetchRealtimeMetrics(creds, activeQueueId, actualRegion, selectedDate, activeTab === 'daily' ? dateTo : selectedDate);
      setUnifiedHistory(metrics.history || []);
      setAgentStats(metrics.agents || []);
      setWrapUpData(metrics.wrapUpData || []);
      setBranchData(metrics.branchData || []);
      setTopCallers(metrics.topCallers || []);
      setError(null);
    } catch (err: any) { setError(err.message); } finally { setIsFetching(false); }
  }, [creds, activeQueueId, actualRegion, selectedDate, dateTo, activeTab]);

  useEffect(() => {
    if (!creds || !activeQueueId) return;
    fetchData();
    const interval = setInterval(fetchData, POLLING_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [creds, activeQueueId, fetchData]);

  const dailyAggregatedHistory = useMemo(() => {
    if (activeTab === 'interval') return unifiedHistory.map(h => ({ ...h, timestamp: h.timestamp.split(' ')[1] }));
    const days: Record<string, any> = {};
    unifiedHistory.forEach(h => {
      const date = h.timestamp.split(' ')[0];
      if (!days[date]) days[date] = { offered: 0, answered: 0, abandoned: 0, mosSum: 0, mosCount: 0, ahtSum: 0, ahtCount: 0, slMet: 0, agentsMax: 0 };
      const d = days[date];
      d.offered += h.offered; 
      d.answered += h.answered; 
      d.abandoned += h.abandoned; 
      d.agentsMax = Math.max(d.agentsMax, h.agentsCount);
      if (h.mos !== null) { 
        d.mosSum += (h.mos * h.offered); 
        d.mosCount += h.offered; 
      }
      if (h.aht !== null) { 
        d.ahtSum += (h.aht * h.answered); 
        d.ahtCount += h.answered; 
      }
      if (h.slPercent !== null) d.slMet += (h.slPercent * h.offered / 100);
    });
    return Object.keys(days).sort().map(date => ({
      timestamp: new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      offered: days[date].offered, answered: days[date].answered, abandoned: days[date].abandoned,
      mos: days[date].mosCount > 0 ? days[date].mosSum / days[date].mosCount : null,
      aht: days[date].ahtCount > 0 ? days[date].ahtSum / days[date].ahtCount : null,
      slPercent: days[date].offered > 0 ? (days[date].slMet / days[date].offered) * 100 : null,
      agentsCount: days[date].agentsMax, conversationsCount: days[date].offered
    }));
  }, [unifiedHistory, activeTab]);

  const metrics = useMemo(() => {
    const totalOffered = dailyAggregatedHistory.reduce((acc, d) => acc + d.offered, 0);
    const totalAnswered = dailyAggregatedHistory.reduce((acc, d) => acc + d.answered, 0);
    const totalAbandoned = dailyAggregatedHistory.reduce((acc, d) => acc + d.abandoned, 0);
    const totalAgents = agentStats.length;
    const totalSlMet = dailyAggregatedHistory.reduce((acc, d) => acc + (d.slPercent !== null ? (d.slPercent * d.offered / 100) : 0), 0);
    const avgSL = totalOffered > 0 ? (totalSlMet / totalOffered) * 100 : 0;
    const mosOffered = dailyAggregatedHistory.reduce((acc, d) => acc + (d.mos !== null ? d.offered : 0), 0);
    const mosWeight = dailyAggregatedHistory.reduce((acc, d) => acc + (d.mos !== null ? d.mos * d.offered : 0), 0);
    const avgMOS = mosOffered > 0 ? (mosWeight / mosOffered) : null;
    const totalHT = dailyAggregatedHistory.reduce((acc, d) => acc + (d.aht !== null ? (d.aht * d.answered) : 0), 0);
    const avgAHT = totalAnswered > 0 ? (totalHT / totalAnswered) : 0;
    const avgCalls = totalAgents > 0 ? totalAnswered / totalAgents : 0;

    const intervals = dailyAggregatedHistory.map(h => ({
      mos: h.mos || 0, sl: h.slPercent || 0, offered: h.offered, answered: h.answered, abandoned: h.abandoned, agents: h.agentsCount, aht: h.aht || 0, avgCalls: h.agentsCount > 0 ? h.answered / h.agentsCount : 0
    }));

    const max = { mos: Math.max(...intervals.map(i => i.mos)), sl: Math.max(...intervals.map(i => i.sl)), offered: Math.max(...intervals.map(i => i.offered)), answered: Math.max(...intervals.map(i => i.answered)), abandoned: Math.max(...intervals.map(i => i.abandoned)), agents: Math.max(...intervals.map(i => i.agents)), aht: Math.max(...intervals.map(i => i.aht)), avgCalls: Math.max(...intervals.map(i => i.avgCalls)) };
    const min = { mos: Math.min(...intervals.filter(i => i.mos > 0).map(i => i.mos)), sl: Math.min(...intervals.filter(i => i.sl > 0).map(i => i.sl)), offered: Math.min(...intervals.map(i => i.offered)), answered: Math.min(...intervals.map(i => i.answered)), abandoned: Math.min(...intervals.map(i => i.abandoned)), agents: Math.min(...intervals.map(i => i.agents)), aht: Math.min(...intervals.filter(i => i.aht > 0).map(i => i.aht)), avgCalls: Math.min(...intervals.filter(i => i.avgCalls > 0).map(i => i.avgCalls)) };

    return { summary: { mos: avgMOS, sl: avgSL, offered: totalOffered, answered: totalAnswered, abandoned: totalAbandoned, agents: totalAgents, aht: avgAHT, avgCalls: avgCalls }, max, min: { ...min, mos: isFinite(min.mos) ? min.mos : 0, sl: isFinite(min.sl) ? min.sl : 0, aht: isFinite(min.aht) ? min.aht : 0, avgCalls: isFinite(min.avgCalls) ? min.avgCalls : 0 } };
  }, [dailyAggregatedHistory, agentStats]);

  const handleRunAnalysis = useCallback(async () => {
    if (!dailyAggregatedHistory.length) return;
    setIsAnalyzing(true);
    setAnalysis(null);
    try {
      const mosData = dailyAggregatedHistory.filter(d => d.mos != null).map(d => ({ timestamp: d.timestamp, mos: d.mos!, conversationsCount: d.offered }));
      const result = await analyzeMOSPerformance(mosData);
      setAnalysis(result);
    } catch (err: any) { setError(err.message === "RE-AUTH_REQUIRED" ? "Gemini API Key missing." : err.message); } finally { setIsAnalyzing(false); }
  }, [dailyAggregatedHistory]);

  const handleConnect = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    try {
      const gCreds: GenesysCredentials = { ...formData, clientId: formData.clientId.trim(), clientSecret: formData.clientSecret.trim(), orgName: formData.orgName.trim() };
      clearToken();
      const { queueId, actualRegion: foundRegion } = await getQueueIdByName(gCreds, formData.queueName.trim());
      setCreds(gCreds); setActiveQueueId(queueId); setActualRegion(foundRegion); setIsConfigOpen(false);
    } catch (err: any) { setError(err.message); }
  };

  const getRAGColor = (type: 'mos' | 'sl' | 'abandoned', value: number | null, offered?: number) => {
    if (value === null) return 'text-slate-500';
    if (type === 'mos') return value < 4.3 ? 'text-red-600' : value < 4.8 ? 'text-amber-600' : 'text-emerald-600';
    if (type === 'sl') return value < 80 ? 'text-red-600' : value < 90 ? 'text-amber-600' : 'text-emerald-600';
    if (type === 'abandoned') {
      const percent = offered && offered > 0 ? (value / offered) * 100 : 0;
      return percent > 10 ? 'text-red-600' : percent > 5 ? 'text-amber-600' : 'text-emerald-600';
    }
    return 'text-slate-900';
  }

  const renderMetricRow = (label: string, data: any, rowType: 'summary' | 'max' | 'min') => {
    const bgMap = { summary: "bg-white", max: "bg-indigo-50/50", min: "bg-slate-50" };
    const prefix = rowType === 'summary' ? 'Total' : (rowType === 'max' ? 'MAX' : 'MIN');
    const avgPrefix = rowType === 'summary' ? 'Avg.' : (rowType === 'max' ? 'MAX' : 'MIN');

    const abPercent = data.offered > 0 ? (data.abandoned / data.offered) * 100 : 0;
    const abDisplay = (
      <span className="inline-flex items-baseline gap-1">
        <span>{data.abandoned}</span>
        <span className="text-[9px] md:text-[11px] opacity-80 font-black">({abPercent.toFixed(1)}%)</span>
      </span>
    );

    return (
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2 md:gap-3">
        <KPIBox label={`${avgPrefix} MOS`} value={data.mos !== null ? data.mos.toFixed(2) : 'N/A'} icon="fa-microphone-lines" color={getRAGColor('mos', data.mos)} bg={bgMap[rowType]} />
        <KPIBox label={`${avgPrefix} SL%`} value={`${data.sl.toFixed(1)}%`} icon="fa-bolt" color={getRAGColor('sl', data.sl)} bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Offered`} value={data.offered} icon="fa-phone-volume" color="text-slate-900" bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Answered`} value={data.answered} icon="fa-headset" color="text-slate-900" bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Abandoned`} value={abDisplay} icon="fa-phone-slash" color={getRAGColor('abandoned', data.abandoned, data.offered)} bg={bgMap[rowType]} />
        <KPIBox label={`${prefix} Agents`} value={data.agents} icon="fa-users" color="text-slate-900" bg={bgMap[rowType]} />
        <KPIBox label={rowType === 'summary' ? "AHT" : `${prefix} AHT`} value={`${data.aht.toFixed(0)}s`} icon="fa-clock" color="text-slate-900" bg={bgMap[rowType]} />
        <KPIBox label={`${avgPrefix} Calls/Agent`} value={data.avgCalls.toFixed(1)} icon="fa-calculator" color="text-slate-900" bg={bgMap[rowType]} />
      </div>
    );
  };

  const folderColors: Record<SubTabType, string> = {
    summary: '#eab308', charts: '#ea580c', agents: '#db2777', wrapup: '#7c3aed',
    branches: '#2563eb', topcallers: '#0d9488', planner: '#312e81', aiforensics: '#4f46e5'
  };

  const subTabLabels: Record<SubTabType, string> = {
    summary: 'Summary', charts: 'Charts', agents: 'Agents', wrapup: 'Call Reasons',
    branches: 'Branches', topcallers: 'Top Callers', planner: 'Planner', aiforensics: 'AI Analyst'
  };

  return (
    <div className={`min-h-screen relative flex flex-col overflow-x-hidden selection:bg-indigo-500/30 touch-manipulation bg-slate-50`}>
      {isFetching && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-md">
          <div className="bg-white p-10 rounded-[3rem] shadow-2xl flex flex-col items-center gap-6 border border-slate-200">
            <div className="w-14 h-14 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-indigo-700 text-center leading-relaxed">Syncing Mawsool<br/>Genesys Cloud CX2 (UAE)</p>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-2xl border-b border-slate-300 px-6 py-4 md:py-0 min-h-[5.5rem] md:min-h-[8rem] flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4 overflow-hidden w-full md:w-auto">
          <div className="w-14 h-14 bg-white rounded-2xl-shrink-0 flex items-center justify-center shadow-xl border border-slate-200 overflow-hidden">
            <img src="/mawsool.png" alt="Mawsool" className="w-full h-full object-contain" />
          </div>
          <div className="flex flex-col text-slate-900 truncate">
            <h1 className="text-xl md:text-2xl font-black uppercase tracking-tight">Mawsool</h1>
            <div className="flex flex-col text-[9px] font-black text-indigo-700 tracking-wider mt-0.5 uppercase">
              <span>Genesys Cloud CX2 (UAE)</span>
              <span>Super Chicken Queue</span>
              <span>Baghdad (09:00 - 03:00 +1d)</span>
            </div>
          </div>
        </div>

        {!isConfigOpen && (
          <div className="flex flex-wrap items-center justify-center md:justify-end gap-3 md:gap-4 w-full md:w-auto">
            {deferredPrompt && (
              <button onClick={handleInstallClick} className="px-4 py-2 bg-indigo-700 text-white rounded-xl text-[9px] font-black uppercase tracking-widest shadow-lg hover:bg-indigo-600 transition-colors flex items-center gap-2">
                <i className="fa-solid fa-mobile-screen-button"></i> Install App
              </button>
            )}
            <div className="flex bg-slate-200 p-1.5 rounded-xl shadow-inner border border-slate-300">
              {(['interval', 'daily'] as TabType[]).map(t => (
                <button key={t} onClick={() => setActiveTab(t)} className={`px-4 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${activeTab === t ? 'bg-white text-indigo-700 shadow-sm border border-slate-200' : 'text-slate-600 hover:text-slate-900'}`}>{t}</button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="px-3 py-2 bg-slate-100 border border-slate-300 rounded-lg text-[10px] font-black outline-none w-32 focus:border-indigo-500 transition-colors" />
              {activeTab === 'daily' && (
                <><span className="text-slate-400 text-[10px] font-black">-</span><input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="px-3 py-2 bg-slate-100 border border-slate-300 rounded-lg text-[10px] font-black outline-none w-32 focus:border-indigo-500 transition-colors" /></>
              )}
            </div>
            <button onClick={() => setIsConfigOpen(true)} className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-300 text-slate-700 hover:bg-white hover:text-indigo-600 shadow-sm transition-all flex items-center justify-center"><i className="fa-solid fa-sliders"></i></button>
          </div>
        )}
      </header>

      {!isConfigOpen && (
        <div className="sticky top-[5.5rem] md:top-32 z-30 bg-white px-6 pt-10 transition-colors border-b border-slate-100 shadow-sm">
          <div className="flex items-end max-w-[1500px] mx-auto overflow-x-auto no-scrollbar scroll-smooth">
            {(['summary', 'charts', 'agents', 'wrapup', 'branches', 'topcallers', 'planner', 'aiforensics'] as SubTabType[]).map((st, index) => {
              const isActive = activeSubTab === st;
              return (
                <button key={st} onClick={() => setActiveSubTab(st)} style={{ backgroundColor: folderColors[st], zIndex: isActive ? 50 : 10 + index, marginLeft: index === 0 ? 0 : (window.innerWidth < 768 ? '-0.8rem' : '-1.5rem'), clipPath: 'polygon(0% 100%, 0% 15%, 85% 15%, 100% 100%)' }}
                  className={`flex-shrink-0 px-8 py-5 text-[10px] font-black tracking-wider transition-all duration-300 relative ${isActive ? 'translate-y-0 opacity-100 shadow-2xl' : 'translate-y-2 opacity-80 hover:translate-y-1 shadow-md hover:opacity-100'}`}>
                  <span className={`transition-colors font-black text-white drop-shadow-md ${isActive ? 'scale-110' : 'opacity-80'}`}>{subTabLabels[st]}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <main className="flex-grow max-w-[1500px] w-full mx-auto p-4 overflow-visible mt-2">
        {isConfigOpen ? (
          <div className="max-w-xl mx-auto py-10 px-2 min-h-[80vh] flex items-center">
            <div className="w-full bg-[#0a192f] p-10 md:p-14 rounded-[3rem] shadow-2xl relative border border-blue-500/20">
               <div className="relative z-10 flex flex-col items-center mb-10">
                 <div className="w-24 h-24 bg-white/10 rounded-[2.5rem] p-0.5 border border-white/20 shadow-2xl overflow-hidden flex items-center justify-center">
                   <img src="/mawsool.png" alt="Mawsool Logo" className="w-full h-full object-cover" />
                 </div>
                 <h2 className="text-3xl md:text-4xl font-black text-center text-white tracking-tighter uppercase mt-8">Mawsool Terminal</h2>
                 <p className="text-[10px] font-black uppercase text-blue-400 tracking-[0.5em] mt-4">Intelligence & Forensics</p>
               </div>
               <div className="space-y-6 relative z-10">
                 <button onClick={handleConnect} className="w-full py-6 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-[2rem] transition-all shadow-blue-500/20 shadow-2xl active:scale-95 flex items-center justify-center gap-4 border border-blue-400/30">
                   <i className="fa-solid fa-bolt text-lg"></i>
                   <span className="text-xl tracking-tight uppercase">Access Mawsool</span>
                 </button>
                 <div className="flex flex-col items-center">
                   <button onClick={() => setIsDetailsExpanded(!isDetailsExpanded)} className="text-blue-300 hover:text-white text-[10px] font-black uppercase tracking-widest py-3 flex items-center gap-2 transition-all">System Credentials <i className={`fa-solid fa-chevron-down transition-transform ${isDetailsExpanded ? 'rotate-180' : ''}`}></i></button>
                   <div className={`w-full overflow-hidden transition-all duration-500 ${isDetailsExpanded ? 'max-h-[500px] opacity-100 mt-6' : 'max-h-0 opacity-0'}`}>
                     <div className="space-y-4 p-8 bg-white/5 rounded-[2.5rem] border border-white/10 backdrop-blur-sm">
                        <div className="space-y-1.5"><label className="text-[9px] font-black text-blue-400 uppercase tracking-widest ml-1">Client ID</label><input type="text" placeholder="Client ID" value={formData.clientId} onChange={e => setFormData({...formData, clientId: e.target.value})} className="w-full px-5 py-4 bg-white/5 border border-white/10 rounded-2xl text-white text-sm outline-none focus:border-blue-500 transition-all shadow-inner" /></div>
                        <div className="space-y-1.5"><label className="text-[9px] font-black text-blue-400 uppercase tracking-widest ml-1">Client Secret</label><input type="password" placeholder="Client Secret" value={formData.clientSecret} onChange={e => setFormData({...formData, clientSecret: e.target.value})} className="w-full px-5 py-4 bg-white/5 border border-white/10 rounded-2xl text-white text-sm outline-none focus:border-blue-500 transition-all shadow-inner" /></div>
                        <div className="space-y-1.5"><label className="text-[9px] font-black text-blue-400 uppercase tracking-widest ml-1">Queue Name</label><input type="text" placeholder="Queue Name" value={formData.queueName} onChange={e => setFormData({...formData, queueName: e.target.value})} className="w-full px-5 py-4 bg-white/5 border border-white/10 rounded-2xl text-white text-sm outline-none focus:border-blue-500 transition-all shadow-inner" /></div>
                     </div>
                   </div>
                 </div>
                 {error && <div className="p-5 bg-red-500/20 border border-red-500/40 rounded-2xl text-red-200 text-center text-xs font-black uppercase tracking-wide animate-pulse">{error}</div>}
               </div>
               <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-blue-500/5 to-transparent pointer-events-none rounded-[3rem]"></div>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-[2rem] md:rounded-[3rem] p-4 md:p-10 min-h-[600px] overflow-visible pb-32 shadow-2xl border border-slate-200">
            <div className="space-y-10 animate-in fade-in duration-700 slide-in-from-bottom-2">
              {activeSubTab === 'summary' && <div className="space-y-12">{renderMetricRow('Summary', metrics.summary, 'summary')}{renderMetricRow('MAX', metrics.max, 'max')}{renderMetricRow('MIN', metrics.min, 'min')}</div>}
              {activeSubTab === 'charts' && (
                <div className="grid grid-cols-1 gap-12">
                   <div className="bg-slate-50 p-8 rounded-[2.5rem] border border-slate-200 shadow-sm"><h3 className="text-[11px] font-black uppercase mb-6 text-slate-700 tracking-[0.2em] border-l-4 border-indigo-600 pl-4">Quality Trend (MOS)</h3><MOSChart data={dailyAggregatedHistory} threshold={formData.threshold} /></div>
                   <div className="bg-slate-50 p-8 rounded-[2.5rem] border border-slate-200 shadow-sm"><h3 className="text-[11px] font-black uppercase mb-6 text-slate-700 tracking-[0.2em] border-l-4 border-indigo-600 pl-4">Traffic & SL%</h3><div className="h-[450px]"><UnifiedDashboardChart data={dailyAggregatedHistory} /></div></div>
                   <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
                      <div className="bg-slate-50 p-8 rounded-[2.5rem] border border-slate-200 shadow-sm"><h3 className="text-[11px] font-black uppercase mb-6 text-slate-700 tracking-[0.2em] border-l-4 border-indigo-600 pl-4">AHT Trend</h3><AHTChart data={dailyAggregatedHistory} /></div>
                      <div className="bg-slate-50 p-8 rounded-[2.5rem] border border-slate-200 shadow-sm"><h3 className="text-[11px] font-black uppercase mb-6 text-slate-700 tracking-[0.2em] border-l-4 border-indigo-600 pl-4">Active Agents</h3><AgentsChart data={dailyAggregatedHistory} /></div>
                   </div>
                </div>
              )}
              {activeSubTab === 'agents' && <div className="bg-white rounded-[2.5rem] p-2 overflow-hidden border border-slate-200"><AgentPerformanceTable agents={agentStats} /></div>}
              {activeSubTab === 'wrapup' && <div className="h-[650px] bg-slate-50 p-8 rounded-[2.5rem] border border-slate-200"><h3 className="text-[11px] font-black uppercase mb-6 text-slate-700 tracking-[0.2em] border-l-4 border-indigo-600 pl-4">Primary Call Reasons</h3><WrapUpChart data={wrapUpData} /></div>}
              {activeSubTab === 'branches' && <div className="h-[650px] bg-slate-50 p-8 rounded-[2.5rem] border border-slate-200"><h3 className="text-[11px] font-black uppercase mb-6 text-slate-700 tracking-[0.2em] border-l-4 border-indigo-600 pl-4">Branch Volume Distribution</h3><BranchChart data={branchData} /></div>}
              {activeSubTab === 'topcallers' && <div className="h-[650px] bg-slate-50 p-8 rounded-[2.5rem] border border-slate-200"><h3 className="text-[11px] font-black uppercase mb-6 text-slate-700 tracking-[0.2em] border-l-4 border-indigo-600 pl-4">Highest Frequency Callers</h3><TopCallersChart data={topCallers} /></div>}
              {activeSubTab === 'planner' && activeQueueId && <PlannerTab queueId={activeQueueId} />}
              {activeSubTab === 'aiforensics' && (
                <div className="space-y-10 min-h-[450px]">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-6">
                     <h3 className="text-2xl font-black uppercase tracking-tight text-slate-900">AI Forensic Diagnostics</h3>
                     <button onClick={handleRunAnalysis} disabled={isAnalyzing || dailyAggregatedHistory.length === 0} className="px-8 py-4 bg-indigo-700 text-white text-[11px] font-black uppercase tracking-[0.2em] rounded-2xl shadow-xl active:scale-95 disabled:opacity-50 flex items-center gap-3 transition-all hover:bg-indigo-600">
                       {isAnalyzing ? <i className="fa-solid fa-spinner animate-spin"></i> : <i className="fa-solid fa-brain"></i>}
                       {isAnalyzing ? 'Processing...' : 'Run Analysis'}
                     </button>
                  </div>
                  {analysis && <div className="bg-[#0f172a] p-10 md:p-16 rounded-[3.5rem] shadow-2xl border border-indigo-500/40 relative overflow-hidden"><SimpleMarkdown content={analysis} /><div className="absolute bottom-0 right-0 w-64 h-64 bg-indigo-500/5 rounded-full -mr-20 -mb-20 blur-3xl pointer-events-none"></div></div>}
                  {!analysis && !isAnalyzing && (
                    <div className="py-32 flex flex-col items-center justify-center text-slate-300 gap-6">
                      <div className="w-24 h-24 bg-slate-100 rounded-full flex items-center justify-center text-slate-300 border-2 border-dashed border-slate-300"><i className="fa-solid fa-robot text-4xl"></i></div>
                      <p className="text-sm font-black uppercase tracking-[0.3em]">Awaiting Analysis Input</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
      <footer className="fixed bottom-0 left-0 w-full bg-white/90 backdrop-blur-xl border-t border-slate-200 px-8 py-3 flex items-center justify-between z-50">
         <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></div>
            <span className="text-[9px] font-black uppercase text-slate-600 tracking-widest">v40 Stable Build</span>
         </div>
         <div className="text-[9px] font-black uppercase text-slate-400 tracking-tighter">
            © {new Date().getFullYear()} Mawsool Intelligence
         </div>
      </footer>
    </div>
  );
};

export default App;
