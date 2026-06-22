import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { fileURLToPath } from 'url';
import fs from 'fs';
import Database from 'better-sqlite3';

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
  app.use(express.json({ limit: '10mb' }));

  const PORT = 3000;

  // ------------------------------------------------------------
  // SQLite DB設定
  // ------------------------------------------------------------

  // dataフォルダがなければ作成する
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir);
  }

  // SQLiteのDBファイル
  const dbPath = path.join(dataDir, 'signage.db');

  // DBへ接続する。ファイルがなければ自動作成される
  const db = new Database(dbPath);

  // ------------------------------------------------------------
  // テーブル作成
  // ------------------------------------------------------------

  // 駐輪場情報テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS parking_data (
      parking_id TEXT PRIMARY KEY,
      parking_name TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      available_count INTEGER NOT NULL,
      status TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      update_time TEXT NOT NULL
    );
  `);

  // AI検知ログテーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS detection_logs (
      id INTEGER PRIMARY KEY,
      timestamp TEXT NOT NULL,
      user_type TEXT,
      age TEXT,
      gender TEXT,
      speed REAL,
      stay_time REAL
    );
  `);

  // 駐輪場情報取得状態テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS parking_fetch_status (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_error INTEGER NOT NULL,
      message TEXT NOT NULL,
      last_success_time TEXT NOT NULL,
      last_error_time TEXT NOT NULL
    );
  `);

  // ------------------------------------------------------------
  // 駐輪場マスタ情報
  // ------------------------------------------------------------

  const parkingMaster: Record<string, {
    parking_id: string;
    capacity: number;
    lat: number;
    lng: number;
  }> = {
    "梅田東": {
      parking_id: "P001",
      capacity: 100,
      lat: 34.7061,
      lng: 135.4983,
    },
    "サイカパーク梅田東": {
      parking_id: "P002",
      capacity: 120,
      lat: 34.7055,
      lng: 135.5012,
    },
    "キタエリア茶屋町": {
      parking_id: "P003",
      capacity: 80,
      lat: 34.7073,
      lng: 135.4994,
    },
  };

  // ------------------------------------------------------------
  // 初期データ投入
  // ------------------------------------------------------------

  function initializeParkingData() {
    const now = new Date().toISOString();

    const insert = db.prepare(`
      INSERT OR IGNORE INTO parking_data (
        parking_id,
        parking_name,
        capacity,
        available_count,
        status,
        lat,
        lng,
        update_time
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const [parkingName, master] of Object.entries(parkingMaster)) {
      insert.run(
        master.parking_id,
        parkingName,
        master.capacity,
        0,
        "不明",
        master.lat,
        master.lng,
        now
      );
    }
  }

  function initializeParkingFetchStatus() {
    const now = new Date().toISOString();

    db.prepare(`
      INSERT OR IGNORE INTO parking_fetch_status (
        id,
        is_error,
        message,
        last_success_time,
        last_error_time
      )
      VALUES (1, 0, '正常', ?, '')
    `).run(now);
  }

  initializeParkingData();
  initializeParkingFetchStatus();

  // ------------------------------------------------------------
  // DB読み書き用関数
  // ------------------------------------------------------------

  /**
   * DBから画面表示用の駐輪場データを取得する
   * フロント側は今まで通り「駐輪場名をキーにしたオブジェクト」を期待しているため、その形式に変換する
   */
  function getParkingDataForFrontend(): Record<string, ParkingData> {
    const rows = db.prepare(`
      SELECT
        parking_name,
        available_count,
        status,
        lat,
        lng,
        update_time
      FROM parking_data
      ORDER BY parking_id
    `).all() as any[];

    const result: Record<string, ParkingData> = {};

    for (const row of rows) {
      result[row.parking_name] = {
        status: row.status,
        count: row.available_count,
        updated: row.update_time,
        lat: row.lat,
        lng: row.lng,
      };
    }

    return result;
  }

  /**
   * DBからテスト仕様書No.6用の形式で駐輪場データを取得する
   */
  function getParkingDataForTest(): TestParkingData[] {
    const rows = db.prepare(`
      SELECT
        parking_id,
        parking_name,
        capacity,
        available_count,
        update_time
      FROM parking_data
      ORDER BY parking_id
    `).all() as TestParkingData[];

    return rows;
  }

  /**
   * 指定された駐輪場の空き台数をDBに保存する
   */
  function updateParkingCount(parkingName: string, count: number) {
    const now = new Date().toISOString();
    const status = count > 0 ? "空車" : "満車";

    db.prepare(`
      UPDATE parking_data
      SET
        available_count = ?,
        status = ?,
        update_time = ?
      WHERE parking_name = ?
    `).run(count, status, now, parkingName);
  }

  /**
   * 通信状態を正常としてDBに保存する
   */
  function saveFetchSuccess() {
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE parking_fetch_status
      SET
        is_error = 0,
        message = ?,
        last_success_time = ?
      WHERE id = 1
    `).run("正常に駐輪場情報を取得しました。", now);
  }

  /**
   * 通信状態を異常としてDBに保存する
   */
  function saveFetchError() {
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE parking_fetch_status
      SET
        is_error = 1,
        message = ?,
        last_error_time = ?
      WHERE id = 1
    `).run("駐輪場情報サーバへの通信に失敗しました。直前の情報を表示しています。", now);
  }

  /**
   * 駐輪場情報取得状態をDBから取得する
   */
  function getParkingFetchStatus(): ParkingFetchStatus {
    const row = db.prepare(`
      SELECT
        is_error,
        message,
        last_success_time,
        last_error_time
      FROM parking_fetch_status
      WHERE id = 1
    `).get() as any;

    return {
      is_error: row.is_error === 1,
      message: row.message,
      last_success_time: row.last_success_time,
      last_error_time: row.last_error_time,
    };
  }

  // ------------------------------------------------------------
  // No.9 通信異常時表示テスト用の状態管理
  // ------------------------------------------------------------

  // true のとき、駐輪場情報サーバへの通信失敗を意図的に再現する
  let isParkingServerErrorMode = false;

  // ------------------------------------------------------------
  // 駐輪場情報取得元URL
  // ------------------------------------------------------------

  const PARKING_URLS: Record<string, string> = {
    "梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "サイカパーク梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "キタエリア茶屋町": "https://www.neconome.com/S0K01.html?bkn_cd=015302&tab=2",
  };

  /**
   * neconome から駐輪場の空き台数を取得し、DBへ保存する関数
   */
  async function scrapeParkingData() {
    console.log("Scraping parking data from neconome...");

    for (const [name, url] of Object.entries(PARKING_URLS)) {
      try {
        // No.9テスト用：通信異常モードがONの場合、通信失敗を再現する
        if (isParkingServerErrorMode) {
          throw new Error("テスト用：駐輪場情報サーバへの通信失敗を再現しています。");
        }

        // 対象ページのHTMLを取得する
        const response = await axios.get(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
            'Accept':
              'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
          },
          timeout: 10000,
        });

        // cheerioでHTMLを解析する
        const $ = cheerio.load(response.data);

        // HTML内の文字列をまとめて取得し、空白を除去する
        const pageText = $.text().replace(/\s+/g, '');

        // 「現在の空きスペースは〇台です」から台数を取得
        const vacantMatch = pageText.match(/現在の空きスペースは(\d+)台/);

        // 予備として「〇台」の表現から台数を取得
        const countMatch = response.data.match(/(\d+)台/);

        let count = 0;

        if (vacantMatch) {
          count = parseInt(vacantMatch[1], 10);
        } else if (countMatch) {
          count = parseInt(countMatch[1], 10);
        }

        // クラス名から台数を取得する予備処理
        if (count === 0) {
          const classCount = $('.vacant_num, .count, .available').text().trim();

          if (classCount && !isNaN(parseInt(classCount, 10))) {
            count = parseInt(classCount, 10);
          }
        }

        // DBに保存する
        updateParkingCount(name, count);

        // 通信成功状態をDBに保存する
        saveFetchSuccess();
      } catch (error) {
        // 通信失敗してもサーバーは止めない
        // DBのparking_dataは更新しないため、直前情報が残る
        console.error(`Error scraping ${name}:`, error);

        // 通信エラー状態をDBに保存する
        saveFetchError();
      }
    }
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
   */
  app.get('/api/parking', (req, res) => {
    res.json(getParkingDataForFrontend());
  });

  /**
   * テスト仕様書No.6用API
   */
  app.get('/api/test-parking', (req, res) => {
    res.json(getParkingDataForTest());
  });

  /**
   * テスト仕様書No.7用API
   * 最短距離案内の確認用に、周辺駐輪場データを固定する
   */
  app.get('/api/test-nearest-parking', (req, res) => {
    const now = new Date().toISOString();

    const update = db.prepare(`
      UPDATE parking_data
      SET
        available_count = ?,
        status = ?,
        update_time = ?
      WHERE parking_name = ?
    `);

    update.run(5, "空車", now, "梅田東");
    update.run(20, "空車", now, "サイカパーク梅田東");
    update.run(30, "空車", now, "キタエリア茶屋町");

    res.json({
      message: "No.7 最短距離案内テスト用データをDBに設定しました。",
      expected_nearest_parking: "梅田東",
      parkingData: getParkingDataForFrontend(),
    });
  });

  /**
   * テスト仕様書No.8用API
   * 駐輪場の空き台数を変更する
   * 例: /api/test-update-parking?name=梅田東&count=3
   */
  app.get('/api/test-update-parking', (req, res) => {
    const name = req.query.name as string;
    const countText = req.query.count as string;
    const count = parseInt(countText, 10);

    // 指定された駐輪場が存在するか確認する
    const target = db.prepare(`
      SELECT parking_name
      FROM parking_data
      WHERE parking_name = ?
    `).get(name) as any;

    if (!name || !target) {
      const names = db.prepare(`
        SELECT parking_name
        FROM parking_data
        ORDER BY parking_id
      `).all() as any[];

      return res.status(400).json({
        message: "指定された駐輪場が存在しません。",
        available_names: names.map((row) => row.parking_name),
      });
    }

    if (isNaN(count)) {
      return res.status(400).json({
        message: "countには数値を指定してください。",
      });
    }

    updateParkingCount(name, count);

    const updated = db.prepare(`
      SELECT
        parking_name,
        available_count,
        status,
        update_time
      FROM parking_data
      WHERE parking_name = ?
    `).get(name) as any;

    res.json({
      message: "駐輪場の空き台数をDB上で更新しました。",
      updated_parking: updated,
    });
  });

  /**
   * テスト仕様書No.9用API
   * 通信異常モードをON/OFFする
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
      parkingFetchStatus: getParkingFetchStatus(),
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
      parkingFetchStatus: getParkingFetchStatus(),
      parkingData: getParkingDataForFrontend(),
    });
  });

  /**
   * 駐輪場情報取得状態を確認するAPI
   */
  app.get('/api/parking-fetch-status', (req, res) => {
    res.json(getParkingFetchStatus());
  });

  /**
   * AIの検知結果ログをDBに保存するAPI
   */
  app.post('/api/logs', (req, res) => {
    const { userType, age, gender, speed, stayTime } = req.body;
    const id = Date.now();
    const timestamp = new Date().toISOString();

    db.prepare(`
      INSERT INTO detection_logs (
        id,
        timestamp,
        user_type,
        age,
        gender,
        speed,
        stay_time
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      timestamp,
      userType ?? null,
      age ?? null,
      gender ?? null,
      speed ?? null,
      stayTime ?? null
    );

    res.status(201).json({
      id,
      timestamp,
      userType,
      age,
      gender,
      speed,
      stayTime,
    });
  });

  /**
   * 分析画面用API
   */
  app.get('/api/analytics', (req, res) => {
    const totalDetections = db.prepare(`
      SELECT COUNT(*) AS count
      FROM detection_logs
    `).get() as any;

    const pedestrianCount = db.prepare(`
      SELECT COUNT(*) AS count
      FROM detection_logs
      WHERE user_type = 'pedestrian'
    `).get() as any;

    const cyclistCount = db.prepare(`
      SELECT COUNT(*) AS count
      FROM detection_logs
      WHERE user_type = 'cyclist'
    `).get() as any;

    const maleCount = db.prepare(`
      SELECT COUNT(*) AS count
      FROM detection_logs
      WHERE gender = 'male'
    `).get() as any;

    const femaleCount = db.prepare(`
      SELECT COUNT(*) AS count
      FROM detection_logs
      WHERE gender = 'female'
    `).get() as any;

    const ageCount = (age: string) => {
      const row = db.prepare(`
        SELECT COUNT(*) AS count
        FROM detection_logs
        WHERE age = ?
      `).get(age) as any;

      return row.count;
    };

    const logs = db.prepare(`
      SELECT
        id,
        timestamp,
        user_type AS userType,
        age,
        gender,
        speed,
        stay_time AS stayTime
      FROM detection_logs
      ORDER BY timestamp DESC
      LIMIT 50
    `).all();

    const stats = {
      totalDetections: totalDetections.count,
      byType: {
        pedestrian: pedestrianCount.count,
        cyclist: cyclistCount.count,
      },
      byGender: {
        male: maleCount.count,
        female: femaleCount.count,
      },
      byAge: {
        '10s': ageCount('10s'),
        '20s': ageCount('20s'),
        '30s': ageCount('30s'),
        '40s': ageCount('40s'),
        '50s': ageCount('50s'),
        '60+': ageCount('60+'),
      },
      logs,
    };

    res.json(stats);
  });

  // ------------------------------------------------------------
  // フロントエンド配信設定
  // ------------------------------------------------------------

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

  // ------------------------------------------------------------
  // サーバー起動
  // ------------------------------------------------------------

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`SQLite DB: ${dbPath}`);
    console.log(`Parking API: http://localhost:${PORT}/api/parking`);
    console.log(`Test Parking API: http://localhost:${PORT}/api/test-parking`);
    console.log(`Test Nearest Parking API: http://localhost:${PORT}/api/test-nearest-parking`);
    console.log(`Test Update Parking API: http://localhost:${PORT}/api/test-update-parking?name=梅田東&count=3`);
    console.log(`Test Parking Error API: http://localhost:${PORT}/api/test-parking-error?mode=on`);
    console.log(`Parking Fetch Status API: http://localhost:${PORT}/api/parking-fetch-status`);
  });
}

startServer();
