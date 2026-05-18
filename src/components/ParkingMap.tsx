import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface ParkingMapProps {
  currentLocation: { lat: number; lng: number }; // 現在地の座標
  targetParking: { name: string; lat: number; lng: number } | null; // 目的地（駐輪場）の情報
}

export default function ParkingMap({ currentLocation, targetParking }: ParkingMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const leafletMap = useRef<L.Map | null>(null);
  const routeLine = useRef<L.Polyline | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);

  // マップの初期化（コンポーネントが最初に表示された時に一回だけ実行）
  useEffect(() => {
    if (!mapRef.current || leafletMap.current) return;

    // 地図オブジェクトを作成。ズームコントロールなどはサイネージ向けに非表示
    leafletMap.current = L.map(mapRef.current, {
      zoomControl: false,
      attributionControl: false
    }).setView([currentLocation.lat, currentLocation.lng], 16);

    // OpenStreetMapのタイル（地図画像）を読み込む
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(leafletMap.current);
    
    // マーカー（現在地や目的地）をまとめるグループを作成
    markers.current = L.layerGroup().addTo(leafletMap.current);
  }, []);

  // 目的地が変わった時に、マーカーとルート案内を更新
  useEffect(() => {
    if (!leafletMap.current || !markers.current) return;

    // 古いマーカーを一旦全部消す
    markers.current.clearLayers();

    // 「現在地」のマーカー（青い点）を作成して地図に追加
    const currentIcon = L.divIcon({
      className: 'custom-div-icon',
      html: `<div style="background-color: #0ea5e9; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px rgba(14, 165, 233, 0.5);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });

    L.marker([currentLocation.lat, currentLocation.lng], { icon: currentIcon }).addTo(markers.current);

    // 目的地（駐輪場）がある場合
    if (targetParking) {
      // 「目的地」のマーカー（緑の点）を作成
      const parkingIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color: #00b368; width: 20px; height: 20px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px rgba(0, 179, 104, 0.5);"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      });

      L.marker([targetParking.lat, targetParking.lng], { icon: parkingIcon }).addTo(markers.current);

      // 公開ルート検索API（OSRM）を使って、徒歩の最短ルートを取得・表示
      fetchRoute(currentLocation, targetParking);
    } else {
      // 目的地がない（歩行者モードなど）場合は、ルートを消して現在地を中心に表示
      if (routeLine.current && leafletMap.current) {
        leafletMap.current.removeLayer(routeLine.current);
        routeLine.current = null;
      }
      leafletMap.current.setView([currentLocation.lat, currentLocation.lng], 16);
    }
  }, [targetParking, currentLocation]);

  /**
   * OSRM APIを使って2点間の最短ルートを取得し、地図上に線を引く関数
   */
  const fetchRoute = async (start: { lat: number; lng: number }, end: { lat: number; lng: number }) => {
    try {
      // OSRM (Open Source Routing Machine) APIを呼び出し
      const url = `https://router.project-osrm.org/route/v1/foot/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.code === 'Ok' && data.routes.length > 0) {
        // 取得した座標データを地図用の形式に変換
        const coordinates = data.routes[0].geometry.coordinates;
        const latLngs = coordinates.map((coord: any) => [coord[1], coord[0]] as [number, number]);

        // 古いルート線を消す
        if (routeLine.current && leafletMap.current) {
          leafletMap.current.removeLayer(routeLine.current);
        }

        // 新しいルート線（青くて太い線）を表示
        if (leafletMap.current) {
          routeLine.current = L.polyline(latLngs, {
            color: '#0ea5e9',
            weight: 8,
            opacity: 0.8,
            lineCap: 'round',
            lineJoin: 'round'
          }).addTo(leafletMap.current);

          // 現在地と目的地が両方入るように、地図の表示範囲を自動調整
          leafletMap.current.fitBounds(routeLine.current.getBounds(), { padding: [50, 50] });
        }
      }
    } catch (error) {
      console.error('Routing error:', error);
    }
  };

  return <div ref={mapRef} className="w-full h-full rounded-[32px] overflow-hidden border-4 border-white/10 shadow-inner" />;
}
