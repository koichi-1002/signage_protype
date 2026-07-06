import React, { useRef, useEffect, useState } from 'react';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import { analyzeDemographics, DemographicData } from '../lib/gemini';

type UserType = 'pedestrian' | 'cyclist' | 'none';
type BBox = [number, number, number, number]; // x, y, width, height

type Point = {
  x: number;
  y: number;
};

function getCenter(bbox: BBox): Point {
  return {
    x: bbox[0] + bbox[2] / 2,
    y: bbox[1] + bbox[3] / 2,
  };
}

function getBottomCenter(bbox: BBox): Point {
  return {
    x: bbox[0] + bbox[2] / 2,
    y: bbox[1] + bbox[3] * 0.85,
  };
}

function getDistance(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

function getIoU(a: BBox, b: BBox): number {
  const ax1 = a[0];
  const ay1 = a[1];
  const ax2 = a[0] + a[2];
  const ay2 = a[1] + a[3];

  const bx1 = b[0];
  const by1 = b[1];
  const bx2 = b[0] + b[2];
  const by2 = b[1] + b[3];

  const ix1 = Math.max(ax1, bx1);
  const iy1 = Math.max(ay1, by1);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);

  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const intersection = iw * ih;

  const union = a[2] * a[3] + b[2] * b[3] - intersection;
  return union === 0 ? 0 : intersection / union;
}

function isPersonNearVehicle(personBox: BBox, vehicleBox: BBox): boolean {
  const personBottom = getBottomCenter(personBox);
  const vehicleCenter = getCenter(vehicleBox);

  const distance = getDistance(personBottom, vehicleCenter);
  const overlap = getIoU(personBox, vehicleBox);

  // 近接しきい値。画面サイズやカメラ距離で調整する
  const threshold = Math.max(80, Math.min(personBox[3], vehicleBox[2]) * 0.9);

  return distance < threshold || overlap > 0.03;
}

function getLargestPrediction<T extends { bbox: number[] }>(items: T[]): T | null {
  if (items.length === 0) return null;

  return items.reduce((largest, current) => {
    const largestArea = largest.bbox[2] * largest.bbox[3];
    const currentArea = current.bbox[2] * current.bbox[3];
    return currentArea > largestArea ? current : largest;
  });
}

interface VisionEngineProps {
  // 検知結果を外部（App.tsxなど）に伝えるためのコールバック
  onDetection: (data: {
    userType: 'pedestrian' | 'cyclist' | 'none';
    demographics?: DemographicData | null;
    isFast?: boolean;
    stayTime?: number;
    speed?: number;
    confidence?: number;
  }) => void;
  isActive: boolean; // 現在このコンポーネントが稼働すべきかどうか
}

export default function VisionEngine({ onDetection, isActive }: VisionEngineProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // 物体検知用のAIモデル(COCO-SSD)
  const [model, setModel] = useState<cocoSsd.ObjectDetection | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  
  // demographic（属性解析）を過剰に実行しないための管理
  const lastCaptureTime = useRef(0);
  const currentUserTypeRef = useRef<UserType>('none');
  const firstSeenTimeRef = useRef<number | null>(null);
  const lastTargetCenterRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastLogTimeRef = useRef(0);
  const latestDemographicsRef = useRef<DemographicData | null>(null);
  const isAnalyzing = useRef(false);
  const [isRateLimited, setIsRateLimited] = useState(false);

  // コンポーネント起動時にAIモデル（TensorFlow.js & COCO-SSD）を読み込む
  useEffect(() => {
    async function loadModel() {
      try {
        await tf.ready();
        const loadedModel = await cocoSsd.load();
        setModel(loadedModel);
      } catch (err) {
        console.error("Model load error:", err);
      } finally {
        setIsInitializing(false);
      }
    }
    loadModel();
  }, []);

// リアルタイムでの物体検知ループ
useEffect(() => {
  if (!isActive) return;

  let animationId: number;

  const detect = async () => {
    if (model && videoRef.current && videoRef.current.readyState === 4) {
      // 現在のビデオフレームから物体を検知
      const predictions = await model.detect(videoRef.current);

      const MIN_SCORE = 0.5;

      // 「人」をフィルタリング
      const people = predictions.filter(
        p => p.class === 'person' && (p.score ?? 0) >= MIN_SCORE
      );

      // 「自転車/バイク」をフィルタリング
      const vehicles = predictions.filter(
        p =>
          (p.class === 'bicycle' || p.class === 'motorcycle') &&
          (p.score ?? 0) >= MIN_SCORE
      );

      // 人と自転車/バイクの位置関係から cyclist を判定
      const cyclistPerson = people.find(person =>
        vehicles.some(vehicle =>
          isPersonNearVehicle(person.bbox as BBox, vehicle.bbox as BBox)
        )
      );

      let userType: UserType = 'none';
      let targetCenter: Point | null = null;
      let confidence = 0;

      if (cyclistPerson) {
        userType = 'cyclist';
        targetCenter = getCenter(cyclistPerson.bbox as BBox);
        confidence = cyclistPerson.score ?? 0;
      } else if (people.length > 0) {
        const mainPerson = getLargestPrediction(people);
        userType = 'pedestrian';
        targetCenter = mainPerson ? getCenter(mainPerson.bbox as BBox) : null;
        confidence = mainPerson?.score ?? 0;
      }

      // stay_time を計算
      const now = Date.now();

      if (userType === 'none') {
        firstSeenTimeRef.current = null;
        lastTargetCenterRef.current = null;
      } else if (
        currentUserTypeRef.current !== userType ||
        firstSeenTimeRef.current === null
      ) {
        firstSeenTimeRef.current = now;
      }

      const stayTime =
        userType !== 'none' && firstSeenTimeRef.current !== null
          ? (now - firstSeenTimeRef.current) / 1000
          : 0;

      // 画面内の移動速度を計算 px/sec
      let speedPxPerSec = 0;

      if (
        targetCenter &&
        lastTargetCenterRef.current &&
        currentUserTypeRef.current === userType
      ) {
        const dt = (now - lastTargetCenterRef.current.t) / 1000;

        if (dt > 0) {
          const distance = getDistance(targetCenter, lastTargetCenterRef.current);
          speedPxPerSec = distance / dt;
        }
      }

      if (targetCenter) {
        lastTargetCenterRef.current = {
          x: targetCenter.x,
          y: targetCenter.y,
          t: now,
        };
      }

      currentUserTypeRef.current = userType;

      // 危険速度判定。しきい値は実験で調整する
      const FAST_THRESHOLD_PX_PER_SEC = 350;
      const isFast =
        userType === 'cyclist' && speedPxPerSec > FAST_THRESHOLD_PX_PER_SEC;

      // 属性解析（年齢・性別の推定）
      // 誰かを検知しており、かつ前回の解析から30秒以上経過している場合にのみ実行
      if (
        userType !== 'none' &&
        !isAnalyzing.current &&
        now - lastCaptureTime.current > 30000
      ) {
        lastCaptureTime.current = now;
        captureAndAnalyze();
      }

      // 親コンポーネントに検知結果を送信
      onDetection({
        userType,
        isFast,
        stayTime,
        speed: speedPxPerSec,
        confidence,
      });
      // ログ保存：毎フレーム送ると多すぎるため、1秒に1回だけ送る
      if (userType !== 'none' && now - lastLogTimeRef.current > 1000) {
        lastLogTimeRef.current = now;
      //コメント外したらログ保存
      //   const demographics = latestDemographicsRef.current;

      //   fetch('/api/logs', {
      //     method: 'POST',
      //     headers: { 'Content-Type': 'application/json' },
      //     body: JSON.stringify({
      //     userType,
      //     age: demographics?.age ?? null,
      //     gender: demographics?.gender ?? null,
      //     speed: Math.round(speedPxPerSec),
      //     stayTime: Math.round(stayTime * 10) / 10,
      //   }),
      // }).catch(err => {
      //   console.error("Detection log error:", err);
      // });
      //ここまで
      }
    }
    

    // 次のフレームで再実行（ループ）
    animationId = requestAnimationFrame(detect);
  };

  detect();

  return () => cancelAnimationFrame(animationId);
}, [model, isActive, onDetection]);

  /**
   * 現在のカメラ映像をキャプチャし、Gemini APIを使って属性解析を行う関数
   */
  const captureAndAnalyze = async () => {
    if (!videoRef.current || !canvasRef.current || isAnalyzing.current) return;
    isAnalyzing.current = true;
    
    // キャンバスに現在のビデオフレームを描画して画像化
    const canvas = canvasRef.current;
    const video = videoRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      isAnalyzing.current = false;
      return;
    }
    
    ctx.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
    
    // Gemini APIで解析（年齢・性別を判定）
    const result = await analyzeDemographics(dataUrl);
    
    if (result === 'rate-limited') {
      // API制限がかかった場合の処理
      setIsRateLimited(true);
      lastCaptureTime.current = Date.now() + 30000;
      setTimeout(() => setIsRateLimited(false), 60000);
    } else if (result) {
      setIsRateLimited(false);
      latestDemographicsRef.current = result;

      onDetection({
        userType: currentUserTypeRef.current,
        demographics: result,
      });
    }
    isAnalyzing.current = false;
  };

  // // カメラ（ウェブカメラ）の初期化
  // useEffect(() => {
  //   if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
  //     navigator.mediaDevices.getUserMedia({ 
  //       video: true 
  //     })
  //       .then(stream => {
  //         if (videoRef.current) {
  //           videoRef.current.srcObject = stream;
  //           setCameraError(null);
  //         }
  //       })
  //       .catch(err => {
  //         console.error("Camera error:", err);
  //         // 各種エラーへの対応
  //         if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
  //           setCameraError("カメラデバイスが見つかりません。ウェブカメラを接続してください。");
  //         } else if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
  //           setCameraError("カメラの使用許可がありません。設定で許可してください。");
  //         } else {
  //           setCameraError("カメラへのアクセスに失敗しました: " + err.message);
  //         }
  //       });
  //   } else {
  //     setCameraError("お使いのブラウザはカメラアクセスをサポートしていません。");
  //   }
  // }, []);
  // ローカル動画ファイルの初期化
  useEffect(() => {
    if (!videoRef.current) return;

    const video = videoRef.current;

    // public/videos/test.mp4 を読み込む
    video.src = "/videos/test.mp4";
    video.loop = true;
    video.muted = true;
    video.playsInline = true;

    video.play()
      .then(() => {
        setCameraError(null);
      })
      .catch(err => {
        console.error("Video file play error:", err);
        setCameraError("動画ファイルの再生に失敗しました。public/videos/test.mp4 が存在するか確認してください。");
      });
  }, []);

  return (
    <div className="relative w-full h-full bg-[#050505] flex items-center justify-center overflow-hidden">
      {/* 実際のビデオ表示（装飾として薄暗くモノクロで表示） */}
      <video 
        ref={videoRef} 
        autoPlay 
        muted 
        playsInline
        className="w-full h-full object-cover opacity-20 grayscale contrast-125"
      />
      {/* 内部処理用の非表示キャンバス */}
      <canvas ref={canvasRef} className="hidden" />
      
      {/* エラーメッセージ表示 */}
      {cameraError && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/90 z-20 p-8">
          <div className="max-w-xs text-center">
            <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-4 border border-red-500/50">
              <span className="text-xl">⚠️</span>
            </div>
            <h3 className="text-white font-black text-sm mb-2 uppercase tracking-tighter">Camera Issue</h3>
            <p className="text-red-200/80 text-[10px] font-medium leading-relaxed">{cameraError}</p>
            <button 
              onClick={() => window.location.reload()}
              className="mt-6 px-4 py-2 bg-white text-black text-[10px] font-black uppercase tracking-widest rounded-lg hover:bg-sky-400 transition-colors"
            >
              Retry
            </button>
          </div>
        </div>
      )}
      {/* API制限時の案内 */}
      {isRateLimited && (
        <div className="absolute top-4 left-4 bg-red-950/80 border border-red-500/50 px-3 py-1 flex items-center gap-2 rounded-full z-20">
          <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
          <span className="text-[10px] font-black text-red-200 uppercase tracking-tighter">AI Quota Exhausted - Cooling down</span>
        </div>
      )}
      {/* 初期化中（読み込み中）の表示 */}
      {isInitializing && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-2 border-white/20 border-t-white rounded-full animate-spin" />
            <p className="font-mono text-xs tracking-widest text-white/60">INITIALIZING AI VISION...</p>
          </div>
        </div>
      )}
      
      {/* デザイン上の装飾枠 */}
      <div className="absolute inset-0 pointer-events-none border-[1px] border-white/10 m-4">
        <div className="absolute top-0 left-0 w-4 h-4 border-t border-l border-white/40" />
        <div className="absolute top-0 right-0 w-4 h-4 border-t border-r border-white/40" />
        <div className="absolute bottom-0 left-0 w-4 h-4 border-b border-l border-white/40" />
        <div className="absolute bottom-0 right-0 w-4 h-4 border-b border-r border-white/40" />
      </div>
    </div>
  );
}
