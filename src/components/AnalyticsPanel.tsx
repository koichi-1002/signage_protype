import React, { useState, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { Users, UserCheck, Activity, Clock } from 'lucide-react';

export default function AnalyticsPanel() {
  // 統計データを保持するステート
  const [stats, setStats] = useState<any>(null);

  /**
   * サーバーの分析APIから統計情報を取得する関数
   */
  const fetchStats = async () => {
    try {
      const res = await fetch('/api/analytics');
      const data = await res.json();
      setStats(data);
    } catch (err) {
      console.error(err);
    }
  };

  // 10秒おきに最新の統計データに更新
  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, 10000);
    return () => clearInterval(interval);
  }, []);

  // データ読み込み中の表示
  if (!stats) return <div className="p-8 text-zinc-500 font-mono">LOADING ANALYTICS...</div>;

  // グラフ表示用に、オブジェクト形式の年齢データを配列形式に変換
  const ageData = Object.entries(stats.byAge).map(([name, value]) => ({ name, value }));
  // グラフの色分け設定
  const COLORS = ['#0ea5e9', '#ec4899', '#f59e0b', '#10b981', '#6366f1', '#f43f5e'];

  return (
    <div className="p-8 bg-zinc-950 min-h-screen text-white font-sans max-w-4xl mx-auto">
      {/* タイトルセクション */}
      <div className="flex items-center justify-between mb-12">
        <div>
          <h1 className="text-4xl font-black tracking-tight mb-2 uppercase">Analytics Hub</h1>
          <p className="text-zinc-500 font-mono text-sm uppercase tracking-widest">Real-time demographic data collation</p>
        </div>
        <Clock className="text-zinc-800" size={48} />
      </div>

      {/* 4つの主要メトリクス（合計検知数、自転車、歩行者、稼働率） */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-12">
        <div className="bg-zinc-900 p-6 border-b-2 border-sky-500">
          <div className="flex items-center gap-2 text-zinc-500 mb-2">
            <Users size={16} />
            <span className="text-[10px] font-bold uppercase tracking-widest">Total Samples</span>
          </div>
          <div className="text-3xl font-black">{stats.totalDetections}</div>
        </div>
        <div className="bg-zinc-900 p-6 border-b-2 border-pink-500">
          <div className="flex items-center gap-2 text-zinc-500 mb-2">
            <Activity size={16} />
            <span className="text-[10px] font-bold uppercase tracking-widest">Cyclists</span>
          </div>
          <div className="text-3xl font-black">{stats.byType.cyclist}</div>
        </div>
        <div className="bg-zinc-900 p-6 border-b-2 border-emerald-500">
          <div className="flex items-center gap-2 text-zinc-500 mb-2">
            <UserCheck size={16} />
            <span className="text-[10px] font-bold uppercase tracking-widest">Pedestrians</span>
          </div>
          <div className="text-3xl font-black">{stats.byType.pedestrian}</div>
        </div>
        <div className="bg-zinc-900 p-6 border-b-2 border-zinc-500">
          <div className="flex items-center gap-2 text-zinc-500 mb-2">
            <Clock size={16} />
            <span className="text-[10px] font-bold uppercase tracking-widest">Uptime</span>
          </div>
          <div className="text-3xl font-black">99.9%</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* 年齢層の棒グラフ */}
        <div className="bg-zinc-900 p-8 rounded-2xl">
          <h3 className="text-lg font-bold mb-6 flex items-center gap-2">
            <div className="w-1 h-4 bg-sky-500" />
            AGE DISTRIBUTION
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ageData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#333" />
                <XAxis dataKey="name" stroke="#666" fontSize={11} strokeWidth={0} />
                <YAxis stroke="#666" fontSize={11} strokeWidth={0} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#18181b', border: 'none', borderRadius: '8px' }}
                  itemStyle={{ color: '#fff', fontSize: '12px' }}
                />
                <Bar dataKey="value" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 男女比のドーナツグラフ */}
        <div className="bg-zinc-900 p-8 rounded-2xl">
          <h3 className="text-lg font-bold mb-6 flex items-center gap-2">
            <div className="w-1 h-4 bg-pink-500" />
            GENDER SPLIT
          </h3>
          <div className="h-64 flex items-center justify-center">
             <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={[
                    { name: 'Male', value: stats.byGender.male },
                    { name: 'Female', value: stats.byGender.female }
                  ]}
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                >
                  <Cell fill="#0ea5e9" />
                  <Cell fill="#ec4899" />
                </Pie>
                <Tooltip 
                  contentStyle={{ backgroundColor: '#18181b', border: 'none', borderRadius: '8px' }}
                  itemStyle={{ color: '#fff', fontSize: '12px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      
      {/* 生のイベントログ表示セクション */}
      <div className="mt-12 bg-zinc-900 p-8 rounded-2xl">
        <h3 className="text-lg font-bold mb-6">RAW EVENT LOG</h3>
        <div className="space-y-4 max-h-64 overflow-y-auto pr-4 scrollbar-thin scrollbar-thumb-zinc-700">
          {stats.logs.reverse().map((log: any) => (
            <div key={log.id} className="flex items-center justify-between py-2 border-b border-zinc-800 text-xs font-mono">
              <span className="text-zinc-500">{new Date(log.timestamp).toLocaleTimeString()}</span>
              <span className="text-sky-400 uppercase">{log.userType}</span>
              <span className="text-white">{log.age} / {log.gender}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
