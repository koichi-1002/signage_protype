/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import VisionEngine from './components/VisionEngine';
import SignageDisplay from './components/SignageDisplay';
import AnalyticsPanel from './components/AnalyticsPanel';
import { LayoutGrid, BarChart3, Camera } from 'lucide-react';

export default function App() {
  // 現在の画面表示（サイネージ画面か分析画面か）を管理するステート
  const [view, setView] = useState<'signage' | 'analytics'>('signage');
  
  // AIカメラからの検知状態（ユーザータイプ、スピード、属性）
  const [detectionState, setDetectionState] = useState<{
    userType: 'pedestrian' | 'cyclist' | 'none';
    isFast: boolean;
    demographics: any;
  }>({
    userType: 'none',
    isFast: false,
    demographics: null,
  });

  // 画面に「実際に表示する」ユーザータイプ。案内を数秒維持するために別管理
  const [displayUserType, setDisplayUserType] = useState<'pedestrian' | 'cyclist' | 'none'>('none');
  
  // サーバーから取得した駐輪場の空きデータ
  const [parkingData, setParkingData] = useState<any>({});
  
  // 自転車案内を終了する前の待機タイマーを保持
  const cyclistLingerTimer = React.useRef<NodeJS.Timeout | null>(null);

  // サーバーから駐輪場データを定期的に取得（ポーリング）
  useEffect(() => {
    const fetchParking = async () => {
      try {
        const res = await fetch('/api/parking');
        const data = await res.json();
        setParkingData(data);
      } catch (err) {
        console.error(err);
      }
    };
    fetchParking();
    const interval = setInterval(fetchParking, 30000); // 30秒ごとに更新
    return () => clearInterval(interval);
  }, []);

  // 自転車検知後の「案内維持（5秒間）」ロジック
  useEffect(() => {
    if (detectionState.userType === 'cyclist') {
      // 自転車が今いるならタイマーをリセットし、案内を表示
      if (cyclistLingerTimer.current) clearTimeout(cyclistLingerTimer.current);
      setDisplayUserType('cyclist');
    } else {
      // 自転車がいなくなったが、現在「自転車案内」を表示中の場合
      if (displayUserType === 'cyclist') {
        if (!cyclistLingerTimer.current) {
          // 5秒待ってから、元の画面（歩行者向けなど）に戻す
          cyclistLingerTimer.current = setTimeout(() => {
            setDisplayUserType(detectionState.userType);
            cyclistLingerTimer.current = null;
          }, 15000);
        }
      } else {
        // それ以外（もともと歩行者など）なら即座に反映
        setDisplayUserType(detectionState.userType);
      }
    }
    return () => {
      if (cyclistLingerTimer.current) {
        clearTimeout(cyclistLingerTimer.current);
        cyclistLingerTimer.current = null;
      }
    };
  }, [detectionState.userType, displayUserType]);

  // AIカメラからの検知データを受け取った時の処理
  const handleDetection = (data: any) => {
    setDetectionState(prev => ({
      ...prev,
      ...data,
      // ユーザーの属性（年齢・性別）は、次の人が来るまで保持する
      demographics: data.demographics !== undefined ? data.demographics : prev.demographics
    }));
  };

  return (
    <div className="flex flex-col h-screen bg-black text-white">
      {/* 画面切り替えボタン（デモ・テスト用） */}
      <div className="absolute top-4 right-4 z-50 flex gap-2">
        <button 
          onClick={() => setView('signage')}
          className={`p-3 rounded-full backdrop-blur-md border ${view === 'signage' ? 'bg-white/20 border-white/40 text-white' : 'bg-black/40 border-white/10 text-white/40 hover:bg-white/10'}`}
        >
          <LayoutGrid size={20} />
        </button>
        <button 
          onClick={() => setView('analytics')}
          className={`p-3 rounded-full backdrop-blur-md border ${view === 'analytics' ? 'bg-white/20 border-white/40 text-white' : 'bg-black/40 border-white/10 text-white/40 hover:bg-white/10'}`}
        >
          <BarChart3 size={20} />
        </button>
      </div>

      {view === 'signage' ? (
        <div className="relative flex-1 flex flex-col md:flex-row shadow-2xl overflow-hidden max-w-[1280px] mx-auto w-full border-x border-white/10">
          
          {/* メインのデジタルサイネージ表示部分 */}
          <div className="flex-1 order-2 md:order-1 border-t md:border-t-0 md:border-r border-white/10">
            <SignageDisplay 
              userType={displayUserType}
              isFast={detectionState.isFast}
              demographics={detectionState.demographics}
              parkingData={parkingData}
            />
          </div>

          {/* AIビジョン（カメラ）の入力を確認するサイドバー */}
          <div className="w-full md:w-[320px] h-[240px] md:h-full order-1 md:order-2 flex flex-col">
            <div className="p-4 bg-zinc-950 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2">
                <Camera size={16} className="text-sky-500" />
                <span className="text-[10px] font-black tracking-widest uppercase">Live Vision Input</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-1.5 h-1.5 bg-red-500 rounded-full animate-pulse" />
                <span className="text-[9px] font-mono text-zinc-500 uppercase">Active</span>
              </div>
            </div>
            <div className="flex-1 min-h-0">
              {/* カメラ解析エンジン。検知データを onDetection で受け取る */}
              <VisionEngine onDetection={handleDetection} isActive={view === 'signage'} />
            </div>
            {/* ステータスパネル：現在誰を検知しているかを表示 */}
            <div className="p-6 bg-zinc-950/80 border-t border-white/10 space-y-4">
              <div className="space-y-1">
                <p className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest">Active Object</p>
                <p className="text-xl font-black uppercase text-white truncate">
                  {detectionState.userType === 'none' ? 'Scanning...' : detectionState.userType}
                </p>
              </div>
              {detectionState.demographics && (
                <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/5">
                  <div>
                    <p className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest">Est. Age</p>
                    <p className="text-lg font-bold text-sky-400">{detectionState.demographics.age}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest">Est. Gender</p>
                    <p className="text-lg font-bold text-pink-400">{detectionState.demographics.gender}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        // 分析画面（AnalyticsPanel）への切り替え
        <div className="flex-1 overflow-y-auto">
          <AnalyticsPanel />
        </div>
      )}

      {/* フッター（装飾用） */}
      <footer className="h-6 bg-zinc-950 flex items-center px-6 justify-between border-t border-white/5">
        <div className="flex items-center gap-4">
          <span className="text-[8px] font-mono text-zinc-600 uppercase tracking-widest">Osaka Kita-ku Smart Gov</span>
          <span className="text-[8px] font-mono text-zinc-800">|</span>
          <span className="text-[8px] font-mono text-zinc-600 uppercase tracking-widest">C1-Project-Signage-Terminal-04</span>
        </div>
        <div className="text-[8px] font-mono text-zinc-600 uppercase tracking-widest">System Operational v1.2.0</div>
      </footer>
    </div>
  );
}

