import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const PORT = 3000;

  // In-memory data storage
  let parkingData: any = {
    "梅田東": { status: "不明", count: 0, updated: new Date().toISOString(), lat: 34.7061, lng: 135.4983 },
    "サイカパーク梅田東": { status: "不明", count: 0, updated: new Date().toISOString(), lat: 34.7055, lng: 135.5012 },
    "キタエリア茶屋町": { status: "不明", count: 0, updated: new Date().toISOString(), lat: 34.7073, lng: 135.4994 }
  };

  const detectionLogs: any[] = [];

  const PARKING_URLS: Record<string, string> = {
    "梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "サイカパーク梅田東": "https://www.neconome.com/S0K01.html?bkn_cd=016144&tab=2",
    "キタエリア茶屋町": "https://www.neconome.com/S0K01.html?bkn_cd=015302&tab=2",
  };

  async function scrapeParkingData() {
    console.log("Scraping parking data from neconome...");
    for (const [name, url] of Object.entries(PARKING_URLS)) {
      try {
        const response = await axios.get(url, {
          headers: { 
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8'
          },
          timeout: 10000
        });
        const $ = cheerio.load(response.data);
        
        // Target neconome specific patterns based on user screenshot
        const pageText = $.text().replace(/\s+/g, '');
        const vacantMatch = pageText.match(/現在の空きスペースは(\d+)台/);
        const countMatch = response.data.match(/(\d+)台/);
        
        let count = 0;
        if (vacantMatch) {
          count = parseInt(vacantMatch[1]);
        } else if (countMatch) {
          count = parseInt(countMatch[1]);
        }
        
        // Final fallback: check for classes often used in neconome
        if (count === 0) {
          const classCount = $('.vacant_num, .count, .available').text().trim();
          if (classCount && !isNaN(parseInt(classCount))) {
            count = parseInt(classCount);
          }
        }
        
        // Determine status based on count
        const status = (count > 0) ? "空車" : (pageText.includes("満車") ? "満車" : "不明");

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

  // Scrape immediately then every 15 minutes
  scrapeParkingData();
  setInterval(scrapeParkingData, 15 * 60 * 1000);

  // API Routes
  app.get('/api/parking', (req, res) => {
    res.json(parkingData);
  });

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

  app.get('/api/analytics', (req, res) => {
    // Basic aggregation for the analytics panel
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
      logs: detectionLogs.slice(-50) // Return last 50 logs
    };
    res.json(stats);
  });

  // Vite middleware setup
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
