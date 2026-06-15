import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { fileURLToPath } from 'url';

// ESモジュール環境で __filename / __dirname を使えるようにする
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 駐輪場データの型定義
type ParkingData = {
  status: string;
  count: number;
  updated: string;
  lat: number;
  lng: number;
};

// テスト仕様書No.6に合わせた返却データの型定義
type TestParkingData = {
  parking_id: string;
  parking_name: string;
  capacity: number;
  available_count: number;
  update_time: string;
};

// 駐輪場情報取得状態の型定義
type ParkingFetchStatus = {
  is_error: boolean;
  message: string;
  last_success_time: string;
  last_error_time: string;
};

async function startServer() {
  const app = express();

  // JSONデータを受け取るための設定
  // 画像解析ログなど、大きめのJSONにも対応できるように10MBまで許可
  app.use(express.json({ limit: '10mb' }));

  const PORT = 3000;

  // ------------------------------------------------------------
  // 駐輪場マスタ情報
  // ------------------------------------------------------------
  // parking_id と capacity は neconome から直接取っているわけではなく、
  // テスト仕様書に合わせるため、システム側で持つ固定情報として定義する
  const parkingMaster: Record<string, { parking_id: string; capacity: number }> = {
    "梅田東": {
      parking_id: "P001",
      capacity: 100,
    },
    "サイカパーク梅田東": {
      parking_id: "P002",
      capacity: 120,
    },
    "キタエリア茶屋町": {
      parking_id: "P003",
      capacity: 80,
    },
  };

  // ------------------------------------------------------------
  // 駐輪場の現在データ
  // ------------------------------------------------------------
  // データベースの代わりに、プロトタイプとしてメモリ上に保持する
  let parkingData: Record<string, ParkingData> = {
    "梅田東": {
      status: "不明",
      count: 0,
      updated: new Date().toISOString(),
      lat: 34.7061,
      lng: 135.4983,
    },
    "サイカパーク梅田東": {
      status: "不明",
      count: 0,
      updated: new Date().toISOString(),
      lat: 34.7055,
      lng: 135.5012,
    },
    "キタエリア茶屋町": {
      status: "不明",
      count: 0,
      updated: new Date().toISOString(),
      lat: 34.7073,
      lng: 135.4994,
    },
  };

  // AI検知のログをメモリ上に保存する配列
  const detectionLogs: any[] = [];

  // ------------------------------------------------------------
  // No.9 通信異常時表示テスト用の状態管理
  // ------------------------------------------------------------

  // true のとき、駐輪場情報サーバへの通信失敗を意図的に再現する
  let isParkingServerErrorMode = false;

  // 駐輪場情報取得の状態を保持する
  let parkingFetchStatus: ParkingFetchStatus = {
    is_error: false,
    message: "正常",
    last_success_time: new Date().toISOString(),
    last_error_time: "",
  };

  // ------------------------------------------------------------
  // 駐輪場情報取得元URL
  // ------------------------------------------------------------
  // neconome の空き情報ページからスクレイピングする
  const PARKING_URLS: Record<string, string> = {
    "梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "サイカパーク梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "キタエリア茶屋町": "https://www.neconome.com/S0K01.html?bkn_cd=015302&tab=2",
  };

  /**
   * neconome から駐輪場の空き台数を取得する関数
   */
  async function scrapeParkingData() {
    console.log("Scraping parking data from neconome...");

    for (const [name, url] of Object.entries(PARKING_URLS)) {
      try {
        // No.9テスト用：
        // 通信異常モードがONの場合、外部の駐輪場情報サーバへの通信失敗を再現する
        if (isParkingServerErrorMode) {
          throw new Error("テスト用：駐輪場情報サーバへの通信失敗を再現しています。");
        }

        // 対象ページのHTMLを取得する
        const response = await axios.get(url, {
          headers: {
            // ブラウザからのアクセスに近づけるためUser-Agentを指定
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
            'Accept':
              'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
          },
          timeout: 10000,
        });

        // cheerioでHTMLを解析できる形に変換する
        const $ = cheerio.load(response.data);

        // HTML内の文字列をまとめて取得し、空白を除去する
        const pageText = $.text().replace(/\s+/g, '');

        // 「現在の空きスペースは〇台です」という文章から空き台数を抽出する
        const vacantMatch = pageText.match(/現在の空きスペースは(\d+)台/);

        // 予備処理として、HTML内の「〇台」という表現から数値を取得する
        const countMatch = response.data.match(/(\d+)台/);

        let count = 0;

        if (vacantMatch) {
          count = parseInt(vacantMatch[1], 10);
        } else if (countMatch) {
          count = parseInt(countMatch[1], 10);
        }

        // クラス名から台数らしき値を取得する予備処理
        if (count === 0) {
          const classCount = $('.vacant_num, .count, .available').text().trim();

          if (classCount && !isNaN(parseInt(classCount, 10))) {
            count = parseInt(classCount, 10);
          }
        }

        // 空き台数からステータスを判定する
        const status = count > 0 ? "空車" : pageText.includes("満車") ? "満車" : "不明";

        const now = new Date().toISOString();

        // 取得したデータでメモリ上の駐輪場情報を更新する
        parkingData[name] = {
          ...parkingData[name],
          status,
          count,
          updated: now,
        };

        // 正常に取得できた場合、取得状態を正常に更新する
        parkingFetchStatus = {
          is_error: false,
          message: "正常に駐輪場情報を取得しました。",
          last_success_time: now,
          last_error_time: parkingFetchStatus.last_error_time,
        };
      } catch (error) {
        // スクレイピングに失敗してもサーバー全体は止めない
        // parkingData は更新しないため、直前に取得できていた情報が保持される
        console.error(`Error scraping ${name}:`, error);

        parkingFetchStatus = {
          is_error: true,
          message: "駐輪場情報サーバへの通信に失敗しました。直前の情報を表示しています。",
          last_success_time: parkingFetchStatus.last_success_time,
          last_error_time: new Date().toISOString(),
        };
      }
    }
  }

  /**
   * 既存の parkingData を、テスト仕様書No.6の形式に変換する関数
   */
  function convertToTestParkingData(): TestParkingData[] {
    return Object.entries(parkingData).map(([parkingName, data]) => {
      const master = parkingMaster[parkingName];

      return {
        // 駐輪場ID
        parking_id: master?.parking_id ?? "UNKNOWN",

        // 駐輪場名
        parking_name: parkingName,

        // 収容台数
        capacity: master?.capacity ?? 0,

        // 空き台数
        available_count: data.count ?? 0,

        // 更新日時
        update_time: data.updated ?? new Date().toISOString(),
      };
    });
  }

  // サーバー起動時に1回スクレイピングを実行する
  scrapeParkingData();

  // 15分ごとに最新の駐輪場情報へ更新する
  setInterval(scrapeParkingData, 15 * 60 * 1000);

  // ------------------------------------------------------------
  // APIエンドポイント
  // ------------------------------------------------------------

  /**
   * 画面表示用API
   * 既存のReact画面が使っているため、形式は変更しない
   */
  app.get('/api/parking', (req, res) => {
    res.json(parkingData);
  });

  /**
   * テスト仕様書No.6用API
   * parking_id、parking_name、capacity、available_count、update_time を返す
   */
  app.get('/api/test-parking', (req, res) => {
    const testParkingData = convertToTestParkingData();
    res.json(testParkingData);
  });

  /**
   * テスト仕様書No.7用API
   * 最短距離案内の確認用に、周辺駐輪場データを固定する
   */
  app.get('/api/test-nearest-parking', (req, res) => {
    const now = new Date().toISOString();

    // 梅田東：現在地から近く、空きあり
    // サイカパーク梅田東：空きありだが、梅田東より遠い
    // キタエリア茶屋町：空き台数は多いが、距離がやや遠い
    parkingData = {
      "梅田東": {
        status: "空車",
        count: 5,
        updated: now,
        lat: 34.7061,
        lng: 135.4983,
      },
      "サイカパーク梅田東": {
        status: "空車",
        count: 20,
        updated: now,
        lat: 34.7055,
        lng: 135.5012,
      },
      "キタエリア茶屋町": {
        status: "空車",
        count: 30,
        updated: now,
        lat: 34.7073,
        lng: 135.4994,
      },
    };

    res.json({
      message: "No.7 最短距離案内テスト用データを設定しました。",
      expected_nearest_parking: "梅田東",
      parkingData,
    });
  });

  /**
   * テスト仕様書No.8用API
   * 駐輪場の空き台数を変更する
   * 例: /api/test-update-parking?name=梅田東&count=3
   */
  app.get('/api/test-update-parking', (req, res) => {
    // クエリパラメータから駐輪場名と変更後の空き台数を取得する
    const name = req.query.name as string;
    const countText = req.query.count as string;

    // countを数値に変換する
    const count = parseInt(countText, 10);

    // 駐輪場名が存在しない場合はエラーを返す
    if (!name || !parkingData[name]) {
      return res.status(400).json({
        message: "指定された駐輪場が存在しません。",
        available_names: Object.keys(parkingData),
      });
    }

    // countが数値でない場合はエラーを返す
    if (isNaN(count)) {
      return res.status(400).json({
        message: "countには数値を指定してください。",
      });
    }

    // 空き台数を更新する
    parkingData[name] = {
      ...parkingData[name],
      count,
      status: count > 0 ? "空車" : "満車",
      updated: new Date().toISOString(),
    };

    // 更新後のデータを返す
    res.json({
      message: "駐輪場の空き台数を更新しました。",
      updated_parking: {
        parking_name: name,
        available_count: parkingData[name].count,
        status: parkingData[name].status,
        update_time: parkingData[name].updated,
      },
    });
  });

  /**
   * テスト仕様書No.9用API
   * 通信異常モードをON/OFFする
   * 例:
   * /api/test-parking-error?mode=on
   * /api/test-parking-error?mode=off
   */
  app.get('/api/test-parking-error', (req, res) => {
    const mode = req.query.mode as string;

    if (mode === "on") {
      isParkingServerErrorMode = true;
    } else if (mode === "off") {
      isParkingServerErrorMode = false;
    } else {
      return res.status(400).json({
        message: "modeには on または off を指定してください。",
        example_on: "/api/test-parking-error?mode=on",
        example_off: "/api/test-parking-error?mode=off",
      });
    }

    res.json({
      message: `通信異常モードを ${isParkingServerErrorMode ? "ON" : "OFF"} にしました。`,
      isParkingServerErrorMode,
      parkingFetchStatus,
    });
  });

  /**
   * テスト仕様書No.9用API
   * 15分待たずに駐輪場情報の再取得処理を手動実行する
   */
  app.get('/api/test-scrape-now', async (req, res) => {
    await scrapeParkingData();

    res.json({
      message: "駐輪場情報の再取得処理を実行しました。",
      parkingFetchStatus,
      parkingData,
    });
  });

  /**
   * 駐輪場情報取得状態を確認するAPI
   */
  app.get('/api/parking-fetch-status', (req, res) => {
    res.json(parkingFetchStatus);
  });

  /**
   * AIの検知結果ログを受け取るAPI
   */
  app.post('/api/logs', (req, res) => {
    const { userType, age, gender, speed, stayTime } = req.body;

    const logEntry = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      userType,
      age,
      gender,
      speed,
      stayTime,
    };

    detectionLogs.push(logEntry);

    res.status(201).json(logEntry);
  });

  /**
   * 分析画面用API
   */
  app.get('/api/analytics', (req, res) => {
    const stats = {
      totalDetections: detectionLogs.length,
      byType: {
        pedestrian: detectionLogs.filter((log) => log.userType === 'pedestrian').length,
        cyclist: detectionLogs.filter((log) => log.userType === 'cyclist').length,
      },
      byGender: {
        male: detectionLogs.filter((log) => log.gender === 'male').length,
        female: detectionLogs.filter((log) => log.gender === 'female').length,
      },
      byAge: {
        '10s': detectionLogs.filter((log) => log.age === '10s').length,
        '20s': detectionLogs.filter((log) => log.age === '20s').length,
        '30s': detectionLogs.filter((log) => log.age === '30s').length,
        '40s': detectionLogs.filter((log) => log.age === '40s').length,
        '50s': detectionLogs.filter((log) => log.age === '50s').length,
        '60+': detectionLogs.filter((log) => log.age === '60+').length,
      },

      // 直近50件だけ返す
      logs: detectionLogs.slice(-50),
    };

    res.json(stats);
  });

  // ------------------------------------------------------------
  // フロントエンド配信設定
  // ------------------------------------------------------------

  if (process.env.NODE_ENV !== 'production') {
    // 開発時はViteのミドルウェアをExpressに接続する
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  } else {
    // 本番時はdistフォルダの静的ファイルを配信する
    const distPath = path.join(process.cwd(), 'dist');

    app.use(express.static(distPath));

    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // ------------------------------------------------------------
  // サーバー起動
  // ------------------------------------------------------------

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Parking API: http://localhost:${PORT}/api/parking`);
    console.log(`Test Parking API: http://localhost:${PORT}/api/test-parking`);
    console.log(`Test Nearest Parking API: http://localhost:${PORT}/api/test-nearest-parking`);
    console.log(`Test Update Parking API: http://localhost:${PORT}/api/test-update-parking?name=梅田東&count=3`);
    console.log(`Test Parking Error API: http://localhost:${PORT}/api/test-parking-error?mode=on`);
    console.log(`Parking Fetch Status API: http://localhost:${PORT}/api/parking-fetch-status`);
  });
}

startServer();
