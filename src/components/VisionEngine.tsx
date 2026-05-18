import React, { useRef, useEffect, useState } from 'react';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import { analyzeDemographics, DemographicData } from '../lib/gemini';

interface VisionEngineProps {
  // 検知結果を外部（App.tsxなど）に伝えるためのコールバック
  onDetection: (data: {
    userType: 'pedestrian' | 'cyclist' | 'none';
    demographics?: DemographicData | null;
    isFast?: boolean;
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
        
        // 「人」と「自転車/バイク」をフィルタリング
        const people = predictions.filter(p => p.class === 'person');
        const bicycles = predictions.filter(p => p.class === 'bicycle' || p.class === 'motorcycle');

        // 検知結果に基づいてユーザータイプを決定
        let userType: 'pedestrian' | 'cyclist' | 'none' = 'none';
        if (bicycles.length > 0) {
          userType = 'cyclist';
        } else if (people.length > 0) {
          userType = 'pedestrian';
        }

        // 速度検知（このプロトタイプではデモ用にランダムで「速すぎる」判定をシミュレート）
        const isFast = userType === 'cyclist' && Math.random() > 0.95; 

        // 属性解析（年齢・性別の推定）
        // 誰かを検知しており、かつ前回の解析から30秒以上経過している場合にのみ実行
        const now = Date.now();
        if (userType !== 'none' && !isAnalyzing.current && now - lastCaptureTime.current > 30000) {
          lastCaptureTime.current = now;
          captureAndAnalyze();
        }

        // 親コンポーネントに検知結果を送信
        onDetection({ userType, isFast });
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
      onDetection({ userType: 'pedestrian', demographics: result });
      
      // 統計のためにサーバー側にログを送信
      try {
        await fetch('/api/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userType: 'pedestrian',
            age: result.age,
            gender: result.gender,
            speed: 0,
            stayTime: 0
          })
        });
      } catch (err) {
        console.error("Log error:", err);
      }
    }
    isAnalyzing.current = false;
  };

  // カメラ（ウェブカメラ）の初期化
  useEffect(() => {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ 
        video: true 
      })
        .then(stream => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            setCameraError(null);
          }
        })
        .catch(err => {
          console.error("Camera error:", err);
          // 各種エラーへの対応
          if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
            setCameraError("カメラデバイスが見つかりません。ウェブカメラを接続してください。");
          } else if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
            setCameraError("カメラの使用許可がありません。設定で許可してください。");
          } else {
            setCameraError("カメラへのアクセスに失敗しました: " + err.message);
          }
        });
    } else {
      setCameraError("お使いのブラウザはカメラアクセスをサポートしていません。");
    }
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
