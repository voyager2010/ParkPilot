import { useCallback, useEffect, useRef, useState } from 'react'
import { createWorker } from 'tesseract.js'
import {
  recognizeIndianPlate,
  validateIndianRegistration,
} from './plateRecognition.js'
import './App.css'

function App() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const workerRef = useRef(null)
  const scanningRef = useRef(false)
  const [cameraOn, setCameraOn] = useState(false)
  const [registration, setRegistration] = useState('')
  const [status, setStatus] = useState('Open the camera and hold a number plate inside the frame for automatic scanning.')
  const [scanning, setScanning] = useState(false)

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    workerRef.current?.terminate()
  }, [])

  async function startCamera() {
    setStatus('Starting camera…')
    setRegistration('')

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('Camera is not supported. Use HTTPS or localhost in a modern browser.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      streamRef.current = stream
      setCameraOn(true)
      setStatus('Camera ready. Hold the number plate inside the frame; scanning will start automatically.')
    } catch (error) {
      setStatus(error.name === 'NotAllowedError'
        ? 'Camera permission denied. Allow camera access and try again.'
        : 'Could not start the camera.')
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraOn(false)
  }

  useEffect(() => {
    if (cameraOn && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      videoRef.current.play().catch(() => {
        setStatus('Camera preview could not start.')
      })
    }
  }, [cameraOn])

  const scanPlate = useCallback(async () => {
    if (scanningRef.current) return
    const video = videoRef.current
    if (!video || video.readyState < 2) {
      return
    }

    const camera = video.parentElement
    if (!camera || !video.videoWidth || !video.videoHeight) {
      setStatus('Camera is not ready. Wait one second and scan again.')
      return
    }

    scanningRef.current = true
    setScanning(true)
    setStatus('Scanning number plate…')

    try {
      const canvas = document.createElement('canvas')
      const scale = Math.max(
        camera.clientWidth / video.videoWidth,
        camera.clientHeight / video.videoHeight,
      )
      const displayedWidth = video.videoWidth * scale
      const displayedHeight = video.videoHeight * scale
      const offsetX = (displayedWidth - camera.clientWidth) / 2
      const offsetY = (displayedHeight - camera.clientHeight) / 2
      const left = Math.max(0, Math.round((camera.clientWidth * 0.12 + offsetX) / scale))
      const top = Math.max(0, Math.round((camera.clientHeight * 0.36 + offsetY) / scale))
      const right = Math.min(video.videoWidth, Math.round((camera.clientWidth * 0.88 + offsetX) / scale))
      const bottom = Math.min(video.videoHeight, Math.round((camera.clientHeight * 0.64 + offsetY) / scale))
      canvas.width = Math.max(1, right - left)
      canvas.height = Math.max(1, bottom - top)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Image processing is unavailable in this browser.')
      context.drawImage(video, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
      if (!blob) throw new Error('Could not capture the camera image.')

      const imageUrl = URL.createObjectURL(blob)
      try {
        if (!workerRef.current) workerRef.current = await createWorker('eng')
        const result = await recognizeIndianPlate(workerRef.current, imageUrl, setStatus)
        const validated = validateIndianRegistration(result.registration)
        if (validated) {
          setRegistration(validated.registration)
          setStatus('Number plate detected.')
        } else {
          setRegistration('')
          setStatus('Number plate not detected clearly. Scan again.')
        }
      } finally {
        URL.revokeObjectURL(imageUrl)
      }
    } catch (error) {
      setStatus(error.message || 'Scanning failed. Please try again.')
    } finally {
      scanningRef.current = false
      setScanning(false)
    }
  }, [])

  useEffect(() => {
    if (!cameraOn || registration) return undefined
    const intervalId = window.setInterval(() => {
      void scanPlate()
    }, 2500)
    return () => window.clearInterval(intervalId)
  }, [cameraOn, registration, scanPlate])

  return (
    <main className="scanner">
      <h1>Number Plate Scanner</h1>

      <div className="camera">
        {cameraOn ? (
          <video ref={videoRef} autoPlay playsInline muted />
        ) : (
          <div className="camera-empty">Camera is off</div>
        )}
        {cameraOn && <div className="frame" />}
      </div>

      <div className="actions">
        {!cameraOn ? (
          <button type="button" onClick={startCamera}>Open camera</button>
        ) : (
          <>
            <button type="button" onClick={scanPlate} disabled={scanning}>
              {scanning ? 'Scanning…' : 'Scan number plate'}
            </button>
            <button type="button" className="secondary" onClick={stopCamera} disabled={scanning}>
              Close camera
            </button>
          </>
        )}
      </div>

      <label htmlFor="registration">Registration number</label>
      <input
        id="registration"
        value={registration}
        onChange={(event) => setRegistration(event.target.value.toUpperCase())}
        placeholder="Automatically filled after scan"
        autoComplete="off"
      />
      <p className="status" role="status">{status}</p>
    </main>
  )
}

export default App
