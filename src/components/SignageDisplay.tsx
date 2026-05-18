import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Bike, PersonStanding, AlertTriangle, MapPin, Navigation } from 'lucide-react';
import ParkingMap from './ParkingMap';

interface SignageDisplayProps {
  userType: 'pedestrian' | 'cyclist' | 'none'; // 現在検知しているユーザーの種別
  isFast: boolean;                            // 走行スピードが速すぎるかどうか
  demographics: any;                         // AIが判定した属性（年齢・性別）
  parkingData: any;                          // 駐輪場の空き台数データ
}

export default function SignageDisplay({ userType, isFast, demographics, parkingData }: SignageDisplayProps) {
  
  // サイネージの設置場所（梅田周辺）を仮定
  const currentLocation = { lat: 34.702485, lng: 135.495951 };

  // 自転車を検知した瞬間に一度だけ出す「SPLASH（通知）」を管理
  const [showSplash, setShowSplash] = React.useState(false);
  const lastUserType = React.useRef(userType);

  // ユーザーが歩行者から自転車に変わった時のイベント
  React.useEffect(() => {
    if (userType === 'cyclist' && lastUserType.current !== 'cyclist') {
      setShowSplash(true);
      const timer = setTimeout(() => setShowSplash(false), 2000); // 2秒間表示
      return () => clearTimeout(timer);
    }
    lastUserType.current = userType;
  }, [userType]);

  // 最も近く、かつ「空きがある」駐輪場を見つけるロジック
  const nearestParking = useMemo(() => {
    const all = Object.entries(parkingData)
      .filter(([_, data]: [string, any]) => data.lat && data.lng)
      .map(([name, data]: [string, any]) => ({ name, ...data }));
    
    if (all.length === 0) return null;

    // 現在地からの距離（直線距離の二乗）を計算して追加
    const withDistance = all.map(p => ({
      ...p,
      distance: Math.sqrt(Math.pow(p.lat - currentLocation.lat, 2) + Math.pow(p.lng - currentLocation.lng, 2))
    }));

    // 近い順に並び替え
    withDistance.sort((a, b) => a.distance - b.distance);

    // まずは「空きがある（count > 0）」一番近いところを探す
    const available = withDistance.find(p => p.count > 0);
    
    // 全部満車なら、純粋に一番近いところを返す
    return available || withDistance[0];
  }, [parkingData]);

  // 歩行者向けの広告を、閲覧者の属性に合わせて決定するロジック
  const getAd = () => {
    if (!demographics) return { title: "Welcome to Umeda", subtitle: "Osaka's Premier District", color: "from-blue-600 to-indigo-700" };
    
    const { age, gender } = demographics;
    
    if (gender === 'female') {
      if (age === '10s' || age === '20s') {
        return { title: "TRENDY CAFE & SWEETS", subtitle: "New popular spots in Chayamachi", color: "from-pink-400 to-rose-500" };
      }
      return { title: "HANKYU BEAUTY SALON", subtitle: "Premium skincare & cosmetic floor", color: "from-emerald-400 to-teal-600" };
    } else {
      if (age === '10s' || age === '20s') {
        return { title: "STREET CULTURE HUB", subtitle: "Check the latest sneaker drops at HEP FIVE", color: "from-orange-500 to-red-600" };
      }
      return { title: "BUSINESS GOURMET GUIDE", subtitle: "Perfect dining spots for meetings", color: "from-slate-700 to-zinc-900" };
    }
  };

  const ad = getAd();

  return (
    <div className="relative w-full h-full bg-[#0a0a0a] overflow-hidden font-sans">
      <AnimatePresence mode="wait">
        
        {/* レベル1: 自転車検知の通知（パッと切り替わる合図） */}
        {showSplash && !isFast && (
          <motion.div
            key="splash"
            initial={{ backgroundColor: "rgba(0,179,104,0)" }}
            animate={{ backgroundColor: "rgba(0,179,104,0.95)" }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-[100] flex flex-col items-center justify-center p-10 text-white"
          >
             <motion.div
               initial={{ scale: 0.5, opacity: 0 }}
               animate={{ scale: 1, opacity: 1 }}
               className="flex flex-col items-center gap-4"
             >
               <div className="w-48 h-48 bg-white text-[#00b368] rounded-full flex items-center justify-center shadow-[0_0_50px_rgba(255,255,255,0.4)]">
                 <Bike size={120} />
               </div>
               <h2 className="text-8xl font-black italic tracking-tighter mt-8">CYCLIST DETECTED</h2>
               <p className="text-3xl font-bold opacity-80 uppercase tracking-widest">駐輪ガイドを表示します</p>
             </motion.div>
          </motion.div>
        )}

        {/* 警告画面: 自転車の速度が速すぎる場合（安全第一！） */}
        {isFast && (
          <motion.div
            key="danger"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-[#8b0000]"
          >
            <div className="relative flex flex-col items-center gap-8 w-full">
              <motion.div
                animate={{ 
                  boxShadow: ["0 0 0px #ff0000", "0 0 100px #ff0000", "0 0 0px #ff0000"],
                  scale: [1, 1.05, 1]
                }}
                transition={{ duration: 1.5, repeat: Infinity }}
                className="w-full py-16 bg-black flex flex-col items-center justify-center border-y-8 border-yellow-500"
              >
                <AlertTriangle size={160} className="text-yellow-500 mb-6" />
                <h2 className="text-[12vw] font-black text-white tracking-tighter leading-none m-0 italic">SLOW DOWN</h2>
                <div className="bg-yellow-500 text-black px-8 py-2 mt-4">
                   <p className="text-4xl font-black uppercase tracking-widest">スピードを落としてください</p>
                </div>
              </motion.div>
            </div>
          </motion.div>
        )}

        {/* モード1: 自転車利用者向け（マップと空き台数を表示） */}
        {!isFast && userType === 'cyclist' && !showSplash && (
          <motion.div
            key="cyclist"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-[#0a2533] flex flex-col p-6 select-none"
          >
            {/* ヘッダー部分 */}
            <div className="flex items-center justify-between mb-4 h-14 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center shadow-lg">
                  <Bike className="text-[#0a2533]" size={24} />
                </div>
                <div className="flex flex-col">
                  <span className="text-sky-300 text-[8px] font-black italic uppercase tracking-widest leading-none">Bicycle Assistant</span>
                  <h1 className="text-white text-2xl font-black tracking-tight leading-none mt-1">駐輪エリア案内</h1>
                </div>
              </div>
              <div className="bg-white/5 backdrop-blur-md px-4 py-1.5 rounded-lg border border-white/10">
                <span className="text-white text-xs font-black font-mono">LIVE STATUS UPDATED</span>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex gap-4 overflow-hidden">
              {/* 左カラム：最寄りの駐輪場情報 */}
              <div className="w-[280px] flex flex-col gap-4 shrink-0 h-full">
                <motion.div
                  initial={{ x: -20, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  className="bg-white rounded-[28px] shadow-2xl p-6 flex flex-col justify-between border-b-4 border-sky-500 min-h-[200px]"
                >
                  <div className="space-y-2">
                    <p className="text-zinc-400 text-[10px] font-black uppercase tracking-widest">Nearest Zone</p>
                    <h2 className="text-[#0a2533] text-xl font-black tracking-tight leading-tight">
                      {nearestParking?.name || "探索中..."}
                    </h2>
                    
                    {nearestParking && (
                      <div className="flex items-baseline gap-1">
                        <span className="text-[#0a2533] text-4xl font-black italic">180</span>
                        <span className="text-[#0a2533] text-lg font-black opacity-30 italic">m</span>
                        <span className="text-[#0a2533] text-xs font-black ml-2 opacity-60">徒歩 2分</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-4 border-t border-zinc-100 flex items-center justify-between">
                    <div className={`px-2 py-1 rounded text-white text-[8px] font-black ${
                      nearestParking?.status === '満車' ? 'bg-red-500' : 'bg-[#00b368]'
                    }`}>
                      {nearestParking?.status === '満車' ? 'FULL' : 'VACANT'}
                    </div>
                    <span className="text-lg font-black font-mono text-[#0a2533]">{nearestParking?.count || 0} UNITS</span>
                  </div>
                </motion.div>

                {/* 他の駐輪場リスト */}
                <div className="flex-1 flex flex-col gap-2 overflow-y-auto pr-1">
                   {Object.entries(parkingData).slice(1, 4).map(([name, data]: [string, any]) => (
                     <div key={name} className="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center justify-between shrink-0">
                        <div className="flex flex-col min-w-0">
                          <p className="text-white text-[10px] font-black truncate">{name}</p>
                          <p className="text-sky-300/30 text-[7px] font-bold uppercase">Adjacent</p>
                        </div>
                        <p className={`text-xs font-black font-mono ml-2 shrink-0 ${data.status === '満車' ? 'text-red-400' : 'text-[#00b368]'}`}>
                          {data.status === '満車' ? 'FULL' : `+${data.count}`}
                        </p>
                     </div>
                   ))}
                </div>
              </div>

              {/* マップ部分：ParkingMapコンポーネントを呼び出し */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex-1 relative h-full rounded-[28px] overflow-hidden border border-white/5"
              >
                <ParkingMap 
                  currentLocation={currentLocation} 
                  targetParking={nearestParking} 
                />
                <div className="absolute top-4 left-4 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10 flex items-center gap-2 z-10 scale-90 origin-top-left">
                   <div className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-ping" />
                   <span className="text-[10px] font-black text-white uppercase italic tracking-widest leading-none">Smart Route Active</span>
                </div>
              </motion.div>
            </div>

            {/* 安全のための注意喚起フッター */}
            <div className="h-10 bg-[#ffcc00] -mx-6 mt-4 flex items-center justify-center gap-4 px-6 text-black shrink-0">
                <AlertTriangle size={18} className="animate-pulse" />
                <span className="text-[10px] font-black uppercase tracking-widest leading-none">CAUTION: WALK WITH BICYCLE IN PASSAGE / 歩行者優先 押して歩きましょう</span>
            </div>
          </motion.div>
        )}

        {/* モード2: 歩行者向け（AI属性に基づいた広告を表示） */}
        {!isFast && (userType === 'pedestrian' || userType === 'none') && !showSplash && (
          <motion.div
            key="pedestrian"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0"
          >
            <div className={`h-full w-full bg-gradient-to-br ${ad.color} p-12 flex flex-col justify-end relative overflow-hidden`}>
              {/* 装飾用SVG背景 */}
              <div className="absolute inset-0 opacity-10 overflow-hidden pointer-events-none">
                <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <path d="M0 100 L100 0 L100 100 Z" fill="rgba(255,255,255,0.1)" />
                </svg>
              </div>

              <div className="relative z-10 max-w-4xl">
                {/* 判定された属性のラベル表示 */}
                {demographics && (
                  <motion.div
                    initial={{ x: -20, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    className="mb-6 inline-flex items-center gap-2 bg-white/10 backdrop-blur-xl px-3 py-1 rounded-lg border border-white/20"
                  >
                    <PersonStanding size={14} className="text-white" />
                    <span className="text-[10px] font-black text-white uppercase tracking-[0.2em]">
                      AI PROFILE: {demographics.gender} / {demographics.age}
                    </span>
                  </motion.div>
                )}
                {/* 広告のメインタイトル */}
                <motion.h2 
                  layoutId="ad-title"
                  className="text-[7vw] font-black text-white leading-none tracking-tighter mb-4 uppercase"
                >
                  {ad.title}
                </motion.h2>
                {/* サブタイトル */}
                <motion.p 
                  layoutId="ad-sub"
                  className="text-2xl font-medium text-white/90 leading-tight mb-12 italic max-w-2xl"
                >
                  {ad.subtitle}
                </motion.p>
                
                <div className="flex items-center gap-6 opacity-30">
                  <div className="w-16 h-[1px] bg-white" />
                  <span className="text-[10px] font-black text-white tracking-[0.4em] uppercase">Osaka Kita Hub</span>
                </div>
              </div>

              {/* 歩行者の視界の端に「自転車検知中」であることを示すバナー */}
              <motion.div 
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                className="absolute bottom-8 right-8 flex flex-col items-end gap-3"
              >
                <div className="bg-white/10 backdrop-blur-2xl px-6 py-6 rounded-[32px] border border-white/20 shadow-2xl flex flex-col gap-4 min-w-[280px]">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-sky-500 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-sky-500/20">
                      <Bike size={24} />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-sky-300 text-[10px] font-black uppercase tracking-widest leading-none mb-1">Cycling Info</span>
                      <span className="text-white text-xl font-black leading-tight">駐輪場の空き状況</span>
                    </div>
                  </div>
                  <div className="bg-black/20 rounded-2xl p-3 flex items-center justify-between">
                    <span className="text-white/60 text-[9px] font-bold">DETECTING CYCLISTS...</span>
                    <div className="flex gap-1">
                       <div className="w-1 h-3 bg-sky-500 animate-[bounce_1s_infinite]" />
                       <div className="w-1 h-3 bg-sky-500 animate-[bounce_1s_infinite_0.2s]" />
                       <div className="w-1 h-3 bg-sky-500 animate-[bounce_1s_infinite_0.4s]" />
                    </div>
                  </div>
                </div>
                <p className="text-white/30 text-[9px] font-mono uppercase tracking-[0.2em] pr-4">Targeted Parking Guidance Active</p>
              </motion.div>
            </div>
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}
