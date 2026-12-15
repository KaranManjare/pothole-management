import { useMemo } from 'react'
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMapEvents } from 'react-leaflet'

const PUNE = [18.5204, 73.8567]

function PickLocation({ onPick }) {
  useMapEvents({ click(event) { onPick?.([event.latlng.lat, event.latlng.lng]) } })
  return null
}

function reportColor(report) {
  if (report.status === 'repaired') return '#8b9099'
  if (report.priority_level === 'Severe') return '#e53935'
  if (report.priority_level === 'Moderate') return '#f28c28'
  return '#e3b900'
}

export default function MapView({ reports = [], position, onPick, zoom = 13, className = '' }) {
  const center = useMemo(() => position || PUNE, [position])
  return (
    <MapContainer center={center} zoom={zoom} scrollWheelZoom={false} className={`map-canvas ${className}`}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {onPick && <PickLocation onPick={onPick} />}
      {position && onPick && <CircleMarker center={position} radius={9} pathOptions={{ color: '#245ff2', fillColor: '#245ff2', fillOpacity: 0.85 }} />}
      {reports.map((report) => (
        <CircleMarker
          key={report.report_id}
          center={[report.latitude, report.longitude]}
          radius={report.priority_level === 'Severe' ? 9 : 7}
          pathOptions={{ color: reportColor(report), fillColor: reportColor(report), fillOpacity: 0.9 }}
        >
          <Tooltip>
            <strong>{report.description}</strong><br />{report.priority_level} · {report.status.replace('_', ' ')}
          </Tooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  )
}
