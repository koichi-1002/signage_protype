import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { fileURLToPath } from 'url';

// ファイルパスの解決（ESモジュール用）
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  // JSONデータの受け入れ設定（画像解析のログなどで使用）
  app.use(express.json({ limit: '10mb' }));

  const PORT = 3000;

  // メモリ内のデータ保存（データベースの代わりとしてのプロトタイプ用）
  let parkingData: any = {
    "梅田東": { status: "不明", count: 0, updated: new Date().toISOString(), lat: 34.7061, lng: 135.4983 },
    "サイカパーク梅田東": { status: "不明", count: 0, updated: new Date().toISOString(), lat: 34.7055, lng: 135.5012 },
    "キタエリア茶屋町": { status: "不明", count: 0, updated: new Date().toISOString(), lat: 34.7073, lng: 135.4994 }
  };

  // AI検知のログを保存する配列
  const detectionLogs: any[] = [];

  // 各駐輪場の最新空き情報を取得するためのURL
  const PARKING_URLS: Record<string, string> = {
    "梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "サイカパーク梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "キタエリア茶屋町": "https://www.neconome.com/S0K01.html?bkn_cd=015302&tab=2",
  };

  /**
   * ウェブスクレイピングを実行して駐輪場の空き状況を取得する関数
   */
  async function scrapeParkingData() {
    console.log("Scraping parking data from neconome...");
    for (const [name, url] of Object.entries(PARKING_URLS)) {
      try {
        // サイトからHTMLを取得
        const response = await axios.get(url, {
          headers: { 
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8'
          },
          timeout: 10000
        });
        const $ = cheerio.load(response.data);
        
        // テキスト情報を解析して空き台数を抽出
        const pageText = $.text().replace(/\s+/g, '');
        const vacantMatch = pageText.match(/現在の空きスペースは(\d+)台/);
        const countMatch = response.data.match(/(\d+)台/);
        
        let count = 0;
        if (vacantMatch) {
          count = parseInt(vacantMatch[1]);
        } else if (countMatch) {
          count = parseInt(countMatch[1]);
        }
        
        // クラス名に基づいた予備の抽出ロジック
        if (count === 0) {
          const classCount = $('.vacant_num, .count, .available').text().trim();
          if (classCount && !isNaN(parseInt(classCount))) {
            count = parseInt(classCount);
          }
        }
        
        // 台数に基づいてステータス（空車/満車）を判定
        const status = (count > 0) ? "空車" : (pageText.includes("満車") ? "満車" : "不明");

        // データの更新
        parkingData[name] = {
          ...parkingData[name],
          status: status,
          count: count,
          updated: new Date().toISOString()
        };
      } catch (error) {
        console.error(`Error scraping ${name}:`, error);
      }
    }
  }

  // サーバー起動時に即時実行し、その後は15分おきに更新
  scrapeParkingData();
  setInterval(scrapeParkingData, 15 * 60 * 1000);

  // --- API エンドポイント（フロントエンドとの通信窓口） ---

  // 現在の駐輪場情報を取得
  app.get('/api/parking', (req, res) => {
    res.json(parkingData);
  });

  // AIの検知結果（ログ）を受け取る
  app.post('/api/logs', (req, res) => {
    const { userType, age, gender, speed, stayTime } = req.body;
    const logEntry = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      userType,
      age,
      gender,
      speed,
      stayTime
    };
    detectionLogs.push(logEntry);
    res.status(201).json(logEntry);
  });

  // 分析パネル用の統計データを計算して返す
  app.get('/api/analytics', (req, res) => {
    const stats = {
      totalDetections: detectionLogs.length,
      byType: {
        pedestrian: detectionLogs.filter(l => l.userType === 'pedestrian').length,
        cyclist: detectionLogs.filter(l => l.userType === 'cyclist').length,
      },
      byGender: {
        male: detectionLogs.filter(l => l.gender === 'male').length,
        female: detectionLogs.filter(l => l.gender === 'female').length,
      },
      byAge: {
        '10s': detectionLogs.filter(l => l.age === '10s').length,
        '20s': detectionLogs.filter(l => l.age === '20s').length,
        '30s': detectionLogs.filter(l => l.age === '30s').length,
        '40s': detectionLogs.filter(l => l.age === '40s').length,
        '50s': detectionLogs.filter(l => l.age === '50s').length,
        '60+': detectionLogs.filter(l => l.age === '60+').length,
      },
      logs: detectionLogs.slice(-50) // 直近50件のログ
    };
    res.json(stats);
  });

  // --- サーバーの配信設定 ---

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // ポート3000でサーバーを待機
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
