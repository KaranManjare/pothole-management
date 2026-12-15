import { useEffect, useRef, useState } from 'react'
import { Camera, LocateFixed, MapPin, ShieldCheck } from 'lucide-react'

function readLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('This browser does not support location access.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED
        ? 'Allow location access to attach your pothole location.'
        : 'Could not get your location. Move outdoors and try again.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  })
}

export default function CameraCapture({ onCapture, captured, onRetake }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [cameraReady, setCameraReady] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraReady(false)
    setVideoReady(false)
  }

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), [])

  useEffect(() => {
    const video = videoRef.current
    const stream = streamRef.current
    if (!cameraReady || !video || !stream) return undefined

    let active = true
    const markVideoReady = () => {
      if (active && video.videoWidth > 0 && video.videoHeight > 0) setVideoReady(true)
    }
    video.addEventListener('loadedmetadata', markVideoReady)
    video.addEventListener('loadeddata', markVideoReady)
    video.addEventListener('playing', markVideoReady)
    video.srcObject = stream
    video.play().then(markVideoReady).catch(() => {
      if (active) {
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        setCameraReady(false)
        setVideoReady(false)
        setError('The camera opened but its preview could not start. Tap Open camera to try again.')
      }
    })
    const timeout = window.setTimeout(() => {
      if (active && !video.videoWidth) {
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        setCameraReady(false)
        setVideoReady(false)
        setError('The camera is taking too long to show a preview. Close other camera apps and tap Open camera to try again.')
      }
    }, 8000)

    return () => {
      active = false
      window.clearTimeout(timeout)
      video.removeEventListener('loadedmetadata', markVideoReady)
      video.removeEventListener('loadeddata', markVideoReady)
      video.removeEventListener('playing', markVideoReady)
    }
  }, [cameraReady])

  const startCamera = async () => {
    setError('')
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera and location require HTTPS on a phone. Open this site over HTTPS, or use localhost on this device.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      streamRef.current = stream
      setCameraReady(true)
    } catch (cause) {
      setError(cause.name === 'NotAllowedError' ? 'Allow camera access in your browser settings, then try again.' : 'Could not start the camera. Check that another app is not using it.')
    }
  }

  const capture = async () => {
    if (!videoReady || !videoRef.current?.videoWidth) {
      setError('Wait for the camera preview, then try again.')
      return
    }
    setError('')
    setBusy(true)
    const locationPromise = readLocation()
    try {
      const canvas = document.createElement('canvas')
      canvas.width = videoRef.current.videoWidth
      canvas.height = videoRef.current.videoHeight
      canvas.getContext('2d').drawImage(videoRef.current, 0, 0, canvas.width, canvas.height)
      const [blob, location] = await Promise.all([
        new Promise((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not capture the photo.')), 'image/jpeg', 0.88)),
        locationPromise,
      ])
      const image = new File([blob], `pothole-${Date.now()}.jpg`, { type: 'image/jpeg' })
      onCapture({ image, ...location })
      stopCamera()
    } catch (cause) {
      setError(cause.message || 'Could not capture the pothole and its location. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (captured) return <div className="captured-proof">
    <img src={captured.preview} alt="Pothole captured with camera" />
    <div className="captured-proof-meta"><span className="captured-check"><ShieldCheck size={15} /></span><div><strong>Photo and location captured</strong><span>{captured.latitude.toFixed(5)}, {captured.longitude.toFixed(5)}</span></div><button type="button" className="text-button" onClick={onRetake}>Retake</button></div>
  </div>

  return <div className="camera-capture">
    {cameraReady ? <div className="camera-live"><video ref={videoRef} autoPlay muted playsInline /><span className="camera-live-tag">{videoReady ? 'LIVE CAMERA' : 'STARTING CAMERA…'}</span><div className="camera-target"><span /></div></div> : <div className="camera-start-panel"><span className="camera-start-icon"><Camera size={22} /></span><strong>Take a live pothole photo</strong><span>We’ll capture your current location at the same time.</span><button type="button" className="button button-outline" onClick={startCamera}><Camera size={15} /> Open camera</button></div>}
    {cameraReady && <button type="button" className="button button-primary camera-shutter" onClick={capture} disabled={busy || !videoReady}><Camera size={17} /> {busy ? 'Capturing photo and location…' : !videoReady ? 'Starting camera preview…' : 'Capture pothole'}</button>}
    <p className="camera-location-hint"><MapPin size={13} /> Your device location is attached when you capture.</p>
    {error && <div className="form-error">{error}</div>}
  </div>
}
