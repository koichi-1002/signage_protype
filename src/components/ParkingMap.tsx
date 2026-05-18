import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface ParkingMapProps {
  currentLocation: { lat: number; lng: number };
  targetParking: { name: string; lat: number; lng: number } | null;
}

export default function ParkingMap({ currentLocation, targetParking }: ParkingMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const leafletMap = useRef<L.Map | null>(null);
  const routeLine = useRef<L.Polyline | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!mapRef.current || leafletMap.current) return;

    // Initialize map
    leafletMap.current = L.map(mapRef.current, {
      zoomControl: false,
      attributionControl: false
    }).setView([currentLocation.lat, currentLocation.lng], 16);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(leafletMap.current);
    
    markers.current = L.layerGroup().addTo(leafletMap.current);
  }, []);

  useEffect(() => {
    if (!leafletMap.current || !markers.current) return;

    markers.current.clearLayers();

    // Add current location marker
    const currentIcon = L.divIcon({
      className: 'custom-div-icon',
      html: `<div style="background-color: #0ea5e9; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px rgba(14, 165, 233, 0.5);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });

    L.marker([currentLocation.lat, currentLocation.lng], { icon: currentIcon }).addTo(markers.current);

    if (targetParking) {
      const parkingIcon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color: #00b368; width: 20px; height: 20px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px rgba(0, 179, 104, 0.5);"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      });

      L.marker([targetParking.lat, targetParking.lng], { icon: parkingIcon }).addTo(markers.current);

      fetchRoute(currentLocation, targetParking);
    } else {
      if (routeLine.current && leafletMap.current) {
        leafletMap.current.removeLayer(routeLine.current);
        routeLine.current = null;
      }
      leafletMap.current.setView([currentLocation.lat, currentLocation.lng], 16);
    }
  }, [targetParking, currentLocation]);

  const fetchRoute = async (start: { lat: number; lng: number }, end: { lat: number; lng: number }) => {
    try {
      const url = `https://router.project-osrm.org/route/v1/foot/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.code === 'Ok' && data.routes.length > 0) {
        const coordinates = data.routes[0].geometry.coordinates;
        const latLngs = coordinates.map((coord: any) => [coord[1], coord[0]] as [number, number]);

        if (routeLine.current && leafletMap.current) {
          leafletMap.current.removeLayer(routeLine.current);
        }

        if (leafletMap.current) {
          routeLine.current = L.polyline(latLngs, {
            color: '#0ea5e9',
            weight: 8,
            opacity: 0.8,
            lineCap: 'round',
            lineJoin: 'round'
          }).addTo(leafletMap.current);

          leafletMap.current.fitBounds(routeLine.current.getBounds(), { padding: [50, 50] });
        }
      }
    } catch (error) {
      console.error('Routing error:', error);
    }
  };

  return <div ref={mapRef} className="w-full h-full rounded-[32px] overflow-hidden border-4 border-white/10 shadow-inner" />;
}
