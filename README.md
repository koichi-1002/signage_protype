# 大阪キタ スマートサイネージ プロジェクト

このプロジェクトは、AI Vision（画像認識）と リアルタイム・ウェブスクレイピングを組み合わせた、自転車利用者向けのスマート案内サインシステムです。

## 主な機能

### 1. AI Vision による動的な画面切り替え
- **歩行者モード**: 普段は地域の広告や情報を表示します。
- **自転車モード**: カメラが「自転車に乗っている人（Cyclist）」を検知すると、瞬時に駐輪場案内モードに切り替わります。
- **表示の継続性**: 自転車がいなくなった後も、迷わず案内を確認できるよう**15秒間**は案内画面を維持します。

### 2. リアルタイム駐輪場情報（スクレイピング）
提携している駐輪場空き情報サイト（neconome.com）から、15分おきに最新の状態を抽出しています。
- **梅田東 / サイカパーク梅田東**
- **キタエリア茶屋町**

### 3. 最短経路の自動計算とマップ表示
現在地から、**空きがある最も近い駐輪場**を特定し、そこまでの最短ルートをマップ上に表示します。

---

## スクレイピングの仕組み（技術解説）

本システムでは、以下の手順で「リアルタイムな空き台数」を取得しています。

1. **サーバーサイド処理**: サーバー（Node.js/Express）側で定期実行（Cron形式）しています。
2. **データの取得**: `axios` ライブラリを使用して、指定された駐輪場情報のHTMLをまるごと取得します。
3. **解析（パース）**: `cheerio` ライブラリを使用して、HTMLの中から特定のパターン（例：「現在の空きスペースは26台です」など）を正規表現やセレクタを使って抽出します。
4. **反映**: 抽出された数値に基づいて、フロントエンドのマップやステータス表示が自動的に更新されます。

## 使用技術
- **Frontend**: React, Tailwind CSS, motion (Framer Motion)
- **AI/Vision**: TensorFlow.js, COCO-SSD (ブラウザでの物体のリアルタイム検知)
- **Backend**: Express (スクレイピングロジックの管理)
- **Data Source**: axios, cheerio (ウェブスクレイピング)

## 注意事項
- このシステムはプロトタイプです。カメラの使用許可をブラウザで与える必要があります。
- マップの経路表示は、取得した位置データを基に計算されています。


# スマートサイネージシステム セットアップガイド（ソフトウェア）

## 1. はじめに

本ドキュメントは、スマートサイネージ試作システムをローカル環境で構築、実行、確認するためのセットアップガイドです。

このシステムは、React/Vite のフロントエンドと Express のバックエンドを組み合わせた Node.js アプリケーションです。ブラウザカメラ映像を TensorFlow.js / COCO-SSD で解析し、歩行者または自転車利用者の検知結果に応じてサイネージ表示を切り替えます。自転車利用者向けには駐輪場の空き情報と地図案内を表示し、検知ログや滞留時間は SQLite に保存されます。

主な機能は以下です。

- カメラ映像を使った歩行者・自転車利用者の検知
- Gemini API を使った広告カテゴリ向けの大まかな属性推定
- 駐輪場空き情報の取得、保存、表示
- 自転車利用者向けの最寄り駐輪場案内
- OpenStreetMap / OSRM を使った地図・徒歩ルート表示
- 検知ログ、滞留時間、分析画面の表示
- API ベースのテスト・検証用エンドポイント

## 2. 前提条件 使用するソフトウェアおよびツール

### 必須ソフトウェア

| ソフトウェア | 推奨バージョン | 用途 |
| --- | --- | --- |
| Node.js | 22 LTS 以上推奨 | フロントエンド、バックエンドの実行 |
| npm | Node.js 同梱版 | 依存パッケージのインストール、スクリプト実行 |
| Git | 任意 | ソース管理、差分確認 |
| Google Chrome / Microsoft Edge | 最新版推奨 | カメラ、地図、AI モデルの動作確認 |

補足:

- Vite 6 系など一部依存関係は Node.js 20.19 以上または 22.12 以上を要求します。迷った場合は Node.js 22 LTS を使用してください。
- `better-sqlite3` はネイティブモジュールです。環境によっては npm インストール時にビルドツールが必要になる場合があります。
- カメラ機能の確認には Web カメラ、またはカメラ付き PC が必要です。

### 外部サービス・API

| サービス | 用途 | 備考 |
| --- | --- | --- |
| Gemini API | カメラ画像から広告カテゴリ向け属性を推定 | `GEMINI_API_KEY` が必要 |
| neconome | 駐輪場空き情報の取得 | サーバー起動時と 15 分ごとに取得 |
| OpenStreetMap | 地図タイル表示 | インターネット接続が必要 |
| OSRM public API | 徒歩ルート表示 | インターネット接続が必要 |

### 主な技術スタック

- Frontend: React 19, Vite, Tailwind CSS, motion, lucide-react
- Vision: TensorFlow.js, COCO-SSD
- AI: `@google/genai`
- Backend: Express, tsx
- Data: SQLite, better-sqlite3
- Scraping: axios, cheerio
- Map: Leaflet, react-leaflet

## 3. セットアップ手順 環境の構築手段

### 1. プロジェクトディレクトリへ移動

```powershell
cd C:\Users\ok230194\Downloads\signage_protype
```

### 2. Node.js / npm の確認

```powershell
node -v
npm -v
```

Node.js が古い場合は、Node.js 22 LTS 以上へ更新してください。

### 3. 依存パッケージのインストール

`package-lock.json` があるため、通常は `npm ci` を使用します。

```powershell
npm ci
```

開発中に依存関係を更新する場合のみ、以下を使用します。

```powershell
npm install
```

### 4. 環境変数ファイルの作成

`.env.example` を元に `.env` を作成します。

```powershell
Copy-Item .env.example .env
```

`.env` を開き、Gemini API キーを設定します。

```env
GEMINI_API_KEY="取得したGemini APIキー"
APP_URL="http://localhost:3000"
```

`GEMINI_API_KEY` が未設定でも画面起動自体は可能ですが、Gemini を使った属性推定は失敗または未取得になります。

### 5. データベースの確認

SQLite データベースは `data/signage.db` に作成されます。存在しない場合は、サーバー起動時に `data` フォルダと DB ファイルが自動作成されます。

作成される主なテーブル:

- `parking_data`: 駐輪場の空き台数、状態、位置情報
- `parking_fetch_status`: 駐輪場情報取得の成功・失敗状態
- `detection_logs`: 検知ログ、滞留時間、表示内容

## 4. 実行手順 実行の手順

### 開発モードで起動

```powershell
npm run dev
```

起動後、ブラウザで以下を開きます。

```text
http://localhost:3000
```

サーバーは `server.ts` から起動し、Express API と Vite の開発ミドルウェアを同じポート `3000` で提供します。

### 初回起動時に行われる処理

1. `data/signage.db` へ接続
2. 必要な SQLite テーブルを作成
3. 駐輪場マスタデータを初期投入
4. neconome から駐輪場情報を取得
5. 15 分間隔で駐輪場情報を再取得
6. Vite 経由でフロントエンド画面を配信

### 画面の操作

- 初期表示はサイネージ画面です。
- カメラ使用許可を求められた場合は許可してください。
- 右上の切り替えボタンでサイネージ画面と分析画面を切り替えられます。
- カメラ内で人を検知すると通常広告表示、自転車利用者相当を検知すると駐輪場案内表示へ切り替わります。
- テスト用に `http://localhost:3000?danger=1` を開くと、高速接近する自転車利用者の検知状態を疑似的に再現できます。

### 動作確認用 API

ブラウザまたは PowerShell から以下を確認できます。

```text
http://localhost:3000/api/parking
http://localhost:3000/api/test-parking
http://localhost:3000/api/parking-fetch-status
http://localhost:3000/api/test-logs
http://localhost:3000/api/analytics
```

PowerShell 例:

```powershell
Invoke-RestMethod http://localhost:3000/api/parking
```

駐輪場データの疑似更新:

```text
http://localhost:3000/api/test-update-parking?name=梅田東&count=3
```

駐輪場情報取得エラーの疑似再現:

```text
http://localhost:3000/api/test-parking-error?mode=on
http://localhost:3000/api/test-scrape-now
http://localhost:3000/api/parking-fetch-status
```

通常状態へ戻す:

```text
http://localhost:3000/api/test-parking-error?mode=off
```

### ビルド確認

```powershell
npm run build
```

生成物は `dist` に出力されます。

### 本番相当で起動

先にビルドします。

```powershell
npm run build
```

PowerShell で本番モードとして起動します。

```powershell
$env:NODE_ENV="production"
npx tsx server.ts
```

本番モードでは `dist` 配下の静的ファイルを Express が配信します。

## 5. トラブルシューティング よくあるエラーとその対処法

### `npm ci` が失敗する

原因:

- Node.js のバージョンが古い
- `better-sqlite3` のネイティブモジュール取得またはビルドに失敗している
- ネットワークやプロキシで npm registry へ接続できない

対処:

```powershell
node -v
npm -v
```

Node.js 22 LTS 以上に更新し、再実行します。

```powershell
npm ci
```

Windows で `better-sqlite3` のビルドエラーが出る場合は、Visual Studio Build Tools の C++ ビルドツールを導入してから再実行してください。

### `http://localhost:3000` が開けない

原因:

- サーバーが起動していない
- ポート 3000 が他プロセスで使用されている
- 起動中に例外が発生している

対処:

```powershell
npm run dev
```

別プロセスが 3000 番を使用している場合は停止してください。

```powershell
netstat -ano | Select-String ":3000"
```

### カメラが映らない

原因:

- ブラウザでカメラ権限を拒否している
- OS 側でカメラ権限が無効
- Web カメラが接続されていない
- HTTPS ではない環境でアクセスしている

対処:

- `localhost` でアクセスしていることを確認します。
- ブラウザのサイト設定でカメラを許可します。
- Windows のプライバシー設定でカメラアクセスを許可します。
- 他のアプリがカメラを占有していないか確認します。

### Gemini の属性解析が動かない

原因:

- `.env` の `GEMINI_API_KEY` が未設定または誤り
- API キーの権限や課金設定に問題がある
- API レート制限に達している
- ネットワークから Gemini API へ接続できない

対処:

- `.env` の `GEMINI_API_KEY` を確認します。
- サーバーを再起動します。
- 429 または rate limit 系のエラーが出る場合は、時間を空けて再実行します。

### 駐輪場情報が更新されない

原因:

- neconome への通信に失敗している
- 対象ページの HTML 構造が変わった
- ネットワーク、プロキシ、ファイアウォールで外部アクセスが制限されている

対処:

```text
http://localhost:3000/api/parking-fetch-status
http://localhost:3000/api/test-scrape-now
```

`parking_fetch_status.is_error` が `true` の場合、直前の成功データを表示しながらエラー状態を保持します。継続して失敗する場合は、`server.ts` の `PARKING_URLS` とスクレイピング処理を確認してください。

### 地図やルートが表示されない

原因:

- OpenStreetMap または OSRM public API へ接続できない
- ネットワーク制限や広告ブロッカーで外部リソースが遮断されている

対処:

- ブラウザの DevTools Console / Network を確認します。
- `https://{s}.tile.openstreetmap.org` と `https://router.project-osrm.org` への通信が許可されているか確認します。

### `/api/crowd-status` が 404 になる

現状の `src/App.tsx` では `/api/crowd-status?range_seconds=60&threshold=5` を呼び出していますが、`server.ts` 側には同名エンドポイントが定義されていません。このためブラウザコンソールに 404 が出る可能性があります。

コア機能の起動自体は可能ですが、混雑判定を本格利用する場合は `server.ts` に `/api/crowd-status` を追加してください。

### 文字化けして見えるファイルがある

`README.md` や一部コメントに文字化けした文字列が含まれています。実装上の識別子や API 動作には影響しない箇所が多いですが、駐輪場名などの表示・比較に使われている文字列は変更時に注意してください。

## 6. 補足情報 その他の注意点や参考資料

### 主要ファイル

| ファイル | 内容 |
| --- | --- |
| `server.ts` | Express API、SQLite 初期化、駐輪場スクレイピング、Vite 配信 |
| `src/App.tsx` | 画面全体、表示切り替え、検知結果の管理 |
| `src/components/VisionEngine.tsx` | カメラ取得、TensorFlow.js / COCO-SSD 検知、Gemini 呼び出し |
| `src/components/SignageDisplay.tsx` | サイネージ表示、駐輪場案内表示 |
| `src/components/ParkingMap.tsx` | Leaflet 地図、OSRM ルート表示 |
| `src/components/AnalyticsPanel.tsx` | 分析画面 |
| `src/lib/gemini.ts` | Gemini API 呼び出しとレスポンス整形 |
| `data/signage.db` | SQLite データベース |
| `.env.example` | 環境変数のテンプレート |

### npm スクリプト

| コマンド | 内容 |
| --- | --- |
| `npm run dev` | Express + Vite 開発サーバーを起動 |
| `npm run build` | Vite で本番用フロントエンドをビルド |
| `npm run preview` | Vite の preview サーバーを起動 |
| `npm run lint` | TypeScript の型チェック |
| `npm run clean` | `dist` を削除 |

注意:

- `npm run clean` は `rm -rf dist` を実行するため、Windows PowerShell 標準環境では動かない場合があります。必要に応じて `Remove-Item -Recurse -Force dist` を使用してください。

### セキュリティ・運用上の注意

- `.env` は `.gitignore` により Git 管理対象外です。API キーをリポジトリにコミットしないでください。
- カメラ画像は Gemini API へ送信されます。利用前にプライバシー要件と利用規約を確認してください。
- `data/signage.db` には検知ログが保存されます。配布・共有時はログの扱いに注意してください。
- neconome、OpenStreetMap、OSRM public API は外部サービスです。商用運用や高頻度アクセスでは、利用規約、アクセス頻度、代替 API の検討が必要です。
- 本システムは試作用途の構成です。本番運用では HTTPS、認証、ログ管理、障害監視、外部 API 障害時のフォールバックを追加してください。

### 参考 URL

- Node.js: https://nodejs.org/
- Vite: https://vite.dev/
- React: https://react.dev/
- TensorFlow.js: https://www.tensorflow.org/js
- COCO-SSD: https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd
- Gemini API: https://ai.google.dev/
- Leaflet: https://leafletjs.com/
- OpenStreetMap: https://www.openstreetmap.org/
- OSRM: https://project-osrm.org/

