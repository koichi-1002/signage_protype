import React, { useRef, useEffect, useState } from 'react';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import { analyzeDemographics, DemographicData } from '../lib/gemini';

interface VisionEngineProps {
  onDetection: (data: {
    userType: 'pedestrian' | 'cyclist' | 'none';
    demographics?: DemographicData | null;
    isFast?: boolean;
  }) => void;
  isActive: boolean;
}

export default function VisionEngine({ onDetection, isActive }: VisionEngineProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [model, setModel] = useState<cocoSsd.ObjectDetection | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const lastCaptureTime = useRef(0);
  const isAnalyzing = useRef(false);
  const [isRateLimited, setIsRateLimited] = useState(false);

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

  useEffect(() => {
    if (!isActive) return;

    let animationId: number;
    const detect = async () => {
      if (model && videoRef.current && videoRef.current.readyState === 4) {
        const predictions = await model.detect(videoRef.current);
        
        const people = predictions.filter(p => p.class === 'person');
        const bicycles = predictions.filter(p => p.class === 'bicycle' || p.class === 'motorcycle');

        let userType: 'pedestrian' | 'cyclist' | 'none' = 'none';
        if (bicycles.length > 0) {
          userType = 'cyclist';
        } else if (people.length > 0) {
          userType = 'pedestrian';
        }

        // Logic for "fast" detection (simulated speed based on size change or movement)
        // For prototype, we'll just check if someone is moving significantly across frames
        // In a real system, we'd track IDs and positions. Here we'll simulate it for UI demo.
        const isFast = userType === 'cyclist' && Math.random() > 0.95; 

        // Demographic capture logic (every 30 seconds when someone is detected)
        const now = Date.now();
        if (userType !== 'none' && !isAnalyzing.current && now - lastCaptureTime.current > 30000) {
          lastCaptureTime.current = now;
          captureAndAnalyze();
        }

        onDetection({ userType, isFast });
      }
      animationId = requestAnimationFrame(detect);
    };

    detect();
    return () => cancelAnimationFrame(animationId);
  }, [model, isActive, onDetection]);

  const captureAndAnalyze = async () => {
    if (!videoRef.current || !canvasRef.current || isAnalyzing.current) return;
    isAnalyzing.current = true;
    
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
    
    const result = await analyzeDemographics(dataUrl);
    
    if (result === 'rate-limited') {
      setIsRateLimited(true);
      // Cooldown: wait 60 seconds before next attempt
      lastCaptureTime.current = Date.now() + 30000;
      setTimeout(() => setIsRateLimited(false), 60000);
    } else if (result) {
      setIsRateLimited(false);
      onDetection({ userType: 'pedestrian', demographics: result });
      
      // Log to server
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
          if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
            setCameraError("Camera device not found. Please connect a webcam.");
          } else if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
            setCameraError("Camera permission denied. Please allow camera access.");
          } else {
            setCameraError("Failed to access camera: " + err.message);
          }
        });
    } else {
      setCameraError("Your browser does not support camera access.");
    }
  }, []);

  return (
    <div className="relative w-full h-full bg-[#050505] flex items-center justify-center overflow-hidden">
      <video 
        ref={videoRef} 
        autoPlay 
        muted 
        playsInline
        className="w-full h-full object-cover opacity-20 grayscale contrast-125"
      />
      <canvas ref={canvasRef} className="hidden" />
      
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
      {isRateLimited && (
        <div className="absolute top-4 left-4 bg-red-950/80 border border-red-500/50 px-3 py-1 flex items-center gap-2 rounded-full z-20">
          <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
          <span className="text-[10px] font-black text-red-200 uppercase tracking-tighter">AI Quota Exhausted - Cooling down</span>
        </div>
      )}
      {isInitializing && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-2 border-white/20 border-t-white rounded-full animate-spin" />
            <p className="font-mono text-xs tracking-widest text-white/60">INITIALIZING AI VISION...</p>
          </div>
        </div>
      )}
      
      {/* Decorative frame for Osaka Kita-ku vibe */}
      <div className="absolute inset-0 pointer-events-none border-[1px] border-white/10 m-4">
        <div className="absolute top-0 left-0 w-4 h-4 border-t border-l border-white/40" />
        <div className="absolute top-0 right-0 w-4 h-4 border-t border-r border-white/40" />
        <div className="absolute bottom-0 left-0 w-4 h-4 border-b border-l border-white/40" />
        <div className="absolute bottom-0 right-0 w-4 h-4 border-b border-r border-white/40" />
      </div>
    </div>
  );
}
